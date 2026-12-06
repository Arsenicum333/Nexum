import UserTransformer from '#transformers/user_transformer'
import presence from '#services/presence'
import ws from '#services/ws'
import db from '@adonisjs/lucid/services/db'
import {
  notificationSettingsValidator,
  statusValidator,
  updateProfileValidator,
} from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'

type NotificationMode = 'all' | 'mentions' | 'off'

const NOTIFICATION_FEED_LIMIT = 50

export default class ProfileController {
  async show({ auth, serialize }: HttpContext) {
    return serialize(UserTransformer.transform(auth.getUserOrFail()))
  }

  async update({ auth, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { firstName, lastName, displayName, username, email } =
      await request.validateUsing(updateProfileValidator)

    const usernameTaken = await db
      .from('users')
      .whereRaw('LOWER(username) = LOWER(?)', [username])
      .whereNot('id', String(user.id))
      .first()
    if (usernameTaken) {
      return response.conflict({ message: 'A user with this username already exists' })
    }

    const emailTaken = await db
      .from('users')
      .whereRaw('LOWER(email) = LOWER(?)', [email])
      .whereNot('id', String(user.id))
      .first()
    if (emailTaken) {
      return response.conflict({ message: 'A user with this email already exists' })
    }

    user.merge({
      firstName,
      lastName,
      displayName: displayName || `${firstName} ${lastName}`,
      username,
      email,
    })

    try {
      await user.save()
    } catch (error) {
      if ((error as { code?: string } | null)?.code === '23505') {
        return response.conflict({
          message: 'A user with this username or email already exists',
        })
      }
      throw error
    }

    ws.emitToUsers(await presence.getRelatedUserIds(String(user.id)), 'user:updated', {
      userId: String(user.id),
      username: user.username,
      displayName: user.displayName,
    })
    return serialize(UserTransformer.transform(user))
  }

  /**
   * Unread messages from other people in the user's channels, newest first.
   * Read state comes from channel_members.last_read_message_id, so the list
   * survives page reloads.
   */
  async notificationFeed({ auth, serialize }: HttpContext) {
    const userId = String(auth.getUserOrFail().id)
    const rows = await db
      .from('messages')
      .join('channel_members as membership', 'membership.channel_id', 'messages.channel_id')
      .join('channels', 'channels.id', 'messages.channel_id')
      .join('users', 'users.id', 'messages.author_id')
      .leftJoin('message_mentions as mention', (join) => {
        join.on('mention.message_id', 'messages.id').andOnVal('mention.mentioned_user_id', userId)
      })
      .where('membership.user_id', userId)
      .where('membership.membership_status', 'ACTIVE')
      .whereNull('channels.deleted_at')
      .whereNull('messages.deleted_at')
      .whereNot('messages.author_id', userId)
      .whereRaw('messages.id > COALESCE(membership.last_read_message_id, 0)')
      .orderBy('messages.id', 'desc')
      .limit(NOTIFICATION_FEED_LIMIT)
      .select(
        'messages.id',
        'messages.content',
        'messages.created_at',
        'messages.author_id',
        'users.display_name',
        'channels.id as channel_id',
        'channels.name as channel_name',
        'channels.workspace_id',
        db.raw('(mention.id IS NOT NULL) AS mentioned')
      )

    return serialize(
      rows.map((row) => ({
        channelId: String(row.channel_id),
        channelName: row.channel_name,
        workspaceId: row.workspace_id ? String(row.workspace_id) : null,
        mentioned: Boolean(row.mentioned),
        message: {
          id: String(row.id),
          text: row.content,
          time: new Date(row.created_at).toISOString(),
          author: row.display_name,
          authorId: String(row.author_id),
        },
      }))
    )
  }

  async markAllRead({ auth, serialize }: HttpContext) {
    const userId = String(auth.getUserOrFail().id)
    await db.rawQuery(
      `UPDATE channel_members AS membership
       SET last_read_message_id = latest.id
       FROM (SELECT channel_id, MAX(id) AS id FROM messages GROUP BY channel_id) AS latest
       WHERE latest.channel_id = membership.channel_id
         AND membership.user_id = ?
         AND membership.membership_status = 'ACTIVE'
         AND (membership.last_read_message_id IS NULL OR membership.last_read_message_id < latest.id)`,
      [userId]
    )
    ws.emitToUsers([userId], 'channels:read-all', {})
    return serialize({ message: 'All messages marked as read' })
  }

  async updateStatus({ auth, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { status } = await request.validateUsing(statusValidator)

    await presence.setPreferredStatus(String(user.id), status)
    return serialize({ status })
  }

  async notifications({ auth, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const settings = await db
      .from('notification_settings')
      .where('user_id', String(user.id))
      .first()

    return serialize({ mode: this.toNotificationMode(settings) })
  }

  async updateNotifications({ auth, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { mode } = await request.validateUsing(notificationSettingsValidator)

    await db
      .insertQuery()
      .table('notification_settings')
      .insert({
        user_id: String(user.id),
        notification_scope: mode === 'mentions' ? 'MENTIONS_ONLY' : 'ALL',
        browser_notifications: mode !== 'off',
        updated_at: new Date(),
      })
      .onConflict('user_id')
      .merge(['notification_scope', 'browser_notifications', 'updated_at'])

    return serialize({ mode })
  }

  private toNotificationMode(
    settings: { notification_scope: string; browser_notifications: boolean } | null
  ): NotificationMode {
    if (!settings) return 'all'
    if (!settings.browser_notifications) return 'off'
    return settings.notification_scope === 'MENTIONS_ONLY' ? 'mentions' : 'all'
  }
}
