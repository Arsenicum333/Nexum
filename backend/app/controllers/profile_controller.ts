import UserTransformer from '#transformers/user_transformer'
import presence from '#services/presence'
import db from '@adonisjs/lucid/services/db'
import { notificationSettingsValidator, statusValidator } from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'

type NotificationMode = 'all' | 'mentions' | 'off'

export default class ProfileController {
  async show({ auth, serialize }: HttpContext) {
    return serialize(UserTransformer.transform(auth.getUserOrFail()))
  }

  async updateStatus({ auth, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { status } = await request.validateUsing(statusValidator)

    await presence.setStatus(String(user.id), status, true)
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
