import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import presence from '#services/presence'
import ws from '#services/ws'
import {
  createChannelValidator,
  createMessageValidator,
  inviteChannelMemberValidator,
  joinChannelValidator,
} from '#validators/channel'

const CHANNEL_LIFETIME_DAYS = 30
const PG_UNIQUE_VIOLATION = '23505'
const KICK_VOTES_REQUIRED = 3
const MESSAGES_PAGE_SIZE = 30
const MESSAGES_MAX_PAGE_SIZE = 100

export default class ChannelsController {
  async members({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return

    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })

    const membership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', String(user.id))
      .where('membership_status', 'ACTIVE')
      .first()
    if (!membership) {
      return response.forbidden({
        message: 'You are not a member of this channel',
      })
    }

    const members = await db
      .from('channel_members as membership')
      .join('users', 'users.id', 'membership.user_id')
      .where('membership.channel_id', channelId)
      .where('membership.membership_status', 'ACTIVE')
      .select(
        'users.id',
        'users.first_name as firstName',
        'users.last_name as lastName',
        'users.display_name as displayName',
        'users.username',
        'users.status',
        'membership.role'
      )
      .orderBy('users.username')

    return serialize(members)
  }

  async index({ auth, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const workspaceId = this.getWorkspaceId(request.input('workspaceId'), response)
    if (!workspaceId) return
    if (!(await this.requireWorkspaceMember(workspaceId, userId, response))) return
    await this.removeExpiredChannels()

    const memberships = await db
      .from('channels')
      .join('channel_members', 'channel_members.channel_id', 'channels.id')
      .where('channel_members.user_id', userId)
      .where('channel_members.membership_status', 'ACTIVE')
      .where('channels.workspace_id', workspaceId)
      .whereNull('channels.deleted_at')
      .select(
        'channels.id',
        'channels.name',
        'channels.channel_type',
        'channels.owner_id',
        'channels.workspace_id',
        db.raw(
          `(SELECT COUNT(*) FROM messages
            WHERE messages.channel_id = channels.id
              AND messages.deleted_at IS NULL
              AND messages.author_id <> ?
              AND messages.id > COALESCE(channel_members.last_read_message_id, 0))::int AS unread_count`,
          [userId]
        )
      )

    const invitations = await db
      .from('invitations')
      .join('channels', 'channels.id', 'invitations.channel_id')
      .where('invitations.invitee_id', userId)
      .where('invitations.status', 'PENDING')
      .where('channels.workspace_id', workspaceId)
      .whereNull('channels.deleted_at')
      .select(
        'channels.id',
        'channels.name',
        'channels.channel_type',
        'channels.owner_id',
        'channels.workspace_id',
        'invitations.id as invitation_id'
      )

    const channels = new Map<string, Record<string, unknown>>()
    for (const channel of memberships) {
      channels.set(String(channel.id), {
        ...this.serializeChannel(channel, userId),
        unreadCount: Number(channel.unread_count || 0),
      })
    }
    for (const channel of invitations) {
      const id = String(channel.id)
      if (!channels.has(id)) {
        channels.set(id, {
          ...this.serializeChannel(channel, userId),
          invited: true,
          invitationId: String(channel.invitation_id),
        })
      }
    }

    return serialize([...channels.values()])
  }

  async markRead({ auth, params, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return
    const requested = this.getMessageCursor(request.input('messageId'), response)
    if (requested === null) return

    const membership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', userId)
      .where('membership_status', 'ACTIVE')
      .first()
    if (!membership) {
      return response.forbidden({ message: 'You are not a member of this channel' })
    }

    const latest = await db.from('messages').where('channel_id', channelId).max('id as id').first()
    let target = latest?.id ? String(latest.id) : null
    if (target && requested && BigInt(requested) < BigInt(target)) target = requested
    if (!target) return serialize({ lastReadMessageId: null })

    await db
      .from('channel_members')
      .where('id', membership.id)
      .where((query) => {
        query.whereNull('last_read_message_id').orWhere('last_read_message_id', '<', target)
      })
      .update({ last_read_message_id: target })

    const unread = await db
      .from('messages')
      .where('channel_id', channelId)
      .whereNull('deleted_at')
      .whereNot('author_id', userId)
      .where('id', '>', target)
      .count('* as total')
      .first()
    const unreadCount = Number(unread?.total || 0)

    ws.emitToUsers([userId], 'channel:read', {
      channelId,
      lastReadMessageId: target,
      unreadCount,
    })
    return serialize({ lastReadMessageId: target, unreadCount })
  }

  async store({ auth, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const { name, type, workspaceId } = await request.validateUsing(createChannelValidator)
    if (!(await this.requireWorkspaceMember(String(workspaceId), userId, response))) return
    await this.removeExpiredChannels()

    const existing = await db
      .from('channels')
      .where('name', name)
      .where('workspace_id', String(workspaceId))
      .whereNull('deleted_at')
      .first()
    if (existing) {
      return response.conflict({
        message: 'A channel with this name already exists in this workspace',
      })
    }

    try {
      const channel = await db.transaction(async (trx) => {
        const [createdChannel] = await trx
          .insertQuery()
          .table('channels')
          .insert({
            name,
            channel_type: type,
            workspace_id: String(workspaceId),
            owner_id: userId,
            last_activity_at: new Date(),
          })
          .returning(['id', 'name', 'channel_type', 'owner_id', 'workspace_id'])

        await trx.insertQuery().table('channel_members').insert({
          channel_id: createdChannel.id,
          user_id: userId,
          role: 'OWNER',
          membership_status: 'ACTIVE',
          joined_at: new Date(),
        })

        return createdChannel
      })

      return response.created(await serialize(this.serializeChannel(channel, userId)))
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        return response.conflict({
          message: 'A channel with this name already exists in this workspace',
        })
      }
      throw error
    }
  }

  async joinPublic({ auth, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const { name, type, workspaceId } = await request.validateUsing(joinChannelValidator)
    if (!(await this.requireWorkspaceMember(String(workspaceId), userId, response))) return

    await this.removeExpiredChannels()
    let channel = await db
      .from('channels')
      .where('name', name)
      .where('workspace_id', String(workspaceId))
      .whereNull('deleted_at')
      .first()
    if (!channel) {
      try {
        const [createdChannel] = await db.transaction(async (trx) => {
          const [created] = await trx
            .insertQuery()
            .table('channels')
            .insert({
              name,
              channel_type: type || 'PUBLIC',
              workspace_id: String(workspaceId),
              owner_id: userId,
              last_activity_at: new Date(),
            })
            .returning(['id', 'name', 'channel_type', 'owner_id', 'workspace_id'])

          await trx.insertQuery().table('channel_members').insert({
            channel_id: created.id,
            user_id: userId,
            role: 'OWNER',
            membership_status: 'ACTIVE',
            joined_at: new Date(),
          })
          return [created]
        })

        return response.created(
          await serialize({
            ...this.serializeChannel(createdChannel, userId),
            created: true,
          })
        )
      } catch (error) {
        if (this.isUniqueViolation(error)) {
          return response.conflict({
            message: 'A channel with this name already exists in this workspace',
          })
        }
        throw error
      }
    }

    const membership = await db
      .from('channel_members')
      .where('channel_id', channel.id)
      .where('user_id', userId)
      .first()
    const activeBan = await db
      .from('channel_bans')
      .where('channel_id', channel.id)
      .where('user_id', userId)
      .whereNull('revoked_at')
      .first()
    if (activeBan) {
      return response.forbidden({
        message: 'You were permanently removed from this channel',
      })
    }
    if (membership?.membership_status === 'ACTIVE') {
      return serialize(this.serializeChannel(channel, userId))
    }
    const pendingInvitation = await db
      .from('invitations')
      .where('channel_id', channel.id)
      .where('invitee_id', userId)
      .where('status', 'PENDING')
      .first()
    if (channel.channel_type === 'PRIVATE' && !pendingInvitation) {
      return response.forbidden({
        message: 'You need an invitation to join this private channel',
      })
    }

    await db.transaction(async (trx) => {
      await this.activateMembership(trx, String(channel.id), userId, membership)
      await this.acceptPendingInvitations(trx, String(channel.id), userId)
    })
    await this.notifyMembersChanged(String(channel.id))

    channel = await db
      .from('channels')
      .where('id', channel.id)
      .select('id', 'name', 'channel_type', 'owner_id', 'workspace_id')
      .first()
    return serialize(this.serializeChannel(channel, userId))
  }

  async leave({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })
    if (String(channel.owner_id) === userId) {
      return response.forbidden({
        message: 'The channel owner cannot leave; use /quit to close it',
      })
    }

    const updated = await db.transaction(async (trx) => {
      const membershipUpdated = await trx
        .from('channel_members')
        .where('channel_id', channelId)
        .where('user_id', userId)
        .where('membership_status', 'ACTIVE')
        .update({ membership_status: 'LEFT', left_at: new Date() })

      if (membershipUpdated) {
        await trx
          .from('kick_votes')
          .where('channel_id', channelId)
          .where('voter_user_id', userId)
          .delete()
      }

      return membershipUpdated
    })

    if (!updated) {
      return response.forbidden({
        message: 'You are not a member of this channel',
      })
    }

    await this.notifyMembersChanged(channelId)
    return serialize({ message: 'You left the channel' })
  }

  async destroy({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })
    if (String(channel.owner_id) !== userId) {
      return response.forbidden({
        message: 'Only the channel creator can delete it',
      })
    }

    const affectedUserIds = await this.getChannelUserIds(channelId)
    await db.from('channels').where('id', channelId).update({ deleted_at: new Date() })
    this.notifyChannelsChanged(affectedUserIds)
    return serialize({ message: 'Channel deleted' })
  }

  async invite({ auth, params, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return
    const { username } = await request.validateUsing(inviteChannelMemberValidator)

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })

    const membership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', userId)
      .where('membership_status', 'ACTIVE')
      .first()
    if (!membership) {
      return response.forbidden({
        message: 'Only channel members can invite users',
      })
    }
    const isOwner = String(channel.owner_id) === userId || membership.role === 'OWNER'
    if (channel.channel_type === 'PRIVATE' && !isOwner) {
      return response.forbidden({
        message: 'Only the channel owner can invite users to a private channel',
      })
    }

    const invitee = await db
      .from('users')
      .whereRaw('LOWER(username) = LOWER(?)', [username])
      .first()
    if (!invitee) return response.notFound({ message: 'User not found' })
    if (String(invitee.id) === userId) {
      return response.unprocessableEntity({
        message: 'You cannot invite yourself',
      })
    }

    if (channel.workspace_id) {
      const inWorkspace = await db
        .from('workspace_members')
        .where('workspace_id', String(channel.workspace_id))
        .where('user_id', String(invitee.id))
        .first()
      if (!inWorkspace) {
        return response.unprocessableEntity({
          message: `@${invitee.username} is not in this workspace yet; add them to the workspace first`,
        })
      }
    }

    const existingMembership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', String(invitee.id))
      .first()
    if (existingMembership?.membership_status === 'ACTIVE') {
      return response.conflict({
        message: 'This user is already a channel member',
      })
    }
    const activeBan = await db
      .from('channel_bans')
      .where('channel_id', channelId)
      .where('user_id', String(invitee.id))
      .whereNull('revoked_at')
      .first()
    if (activeBan) {
      if (!isOwner) {
        return response.forbidden({
          message: 'Only the channel owner can restore this user',
        })
      }

      await db.transaction(async (trx) => {
        await trx.from('channel_bans').where('id', activeBan.id).update({ revoked_at: new Date() })
        await this.activateMembership(trx, channelId, String(invitee.id), existingMembership)
        await this.acceptPendingInvitations(trx, channelId, String(invitee.id))
        await trx
          .from('kick_votes')
          .where('channel_id', channelId)
          .where('target_user_id', String(invitee.id))
          .delete()
      })

      this.notifyChannelsChanged([String(invitee.id)])
      await this.notifyMembersChanged(channelId)
      return serialize({
        message: `Access restored for @${invitee.username}`,
        username: invitee.username,
        restored: true,
      })
    }

    const pendingInvitation = await db
      .from('invitations')
      .where('channel_id', channelId)
      .where('invitee_id', String(invitee.id))
      .where('status', 'PENDING')
      .first()
    if (pendingInvitation) {
      return response.conflict({
        message: 'This user already has a pending invitation',
      })
    }

    let invitation: { id: string | number }
    try {
      ;[invitation] = await db
        .insertQuery()
        .table('invitations')
        .insert({
          channel_id: channelId,
          inviter_id: userId,
          invitee_id: String(invitee.id),
          status: 'PENDING',
        })
        .returning(['id'])
    } catch (error) {
      // Two concurrent invites: the partial unique index lets only one through
      if (this.isUniqueViolation(error)) {
        return response.conflict({ message: 'This user already has a pending invitation' })
      }
      throw error
    }

    this.notifyChannelsChanged([String(invitee.id)])
    const workspace = channel.workspace_id
      ? await db.from('workspaces').where('id', channel.workspace_id).first()
      : null
    ws.emitToUsers([String(invitee.id)], 'invitation:new', {
      channelId,
      channelName: channel.name,
      workspaceId: workspace ? String(workspace.id) : null,
      workspaceName: workspace?.name ?? null,
      inviter: user.username,
    })
    return response.created(
      await serialize({
        invitationId: String(invitation.id),
        username: invitee.username,
      })
    )
  }

  async revoke({ auth, params, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return
    const { username } = await request.validateUsing(inviteChannelMemberValidator)

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })
    if (channel.channel_type !== 'PRIVATE' || String(channel.owner_id) !== userId) {
      return response.forbidden({
        message: 'Only the owner can revoke access to a private channel',
      })
    }

    const target = await db.from('users').whereRaw('LOWER(username) = LOWER(?)', [username]).first()
    if (!target) return response.notFound({ message: 'User not found' })
    if (String(target.id) === userId) {
      return response.unprocessableEntity({
        message: 'The channel owner cannot revoke their own access',
      })
    }

    const membership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', String(target.id))
      .where('membership_status', 'ACTIVE')
      .first()
    const pendingInvitation = await db
      .from('invitations')
      .where('channel_id', channelId)
      .where('invitee_id', String(target.id))
      .where('status', 'PENDING')
      .first()
    if (!membership && !pendingInvitation) {
      return response.notFound({
        message: 'User is not a member and has no pending invitation',
      })
    }

    await db.transaction(async (trx) => {
      if (membership) {
        await trx
          .from('channel_members')
          .where('id', membership.id)
          .update({ membership_status: 'LEFT', left_at: new Date() })
        await trx
          .from('kick_votes')
          .where('channel_id', channelId)
          .where('voter_user_id', String(target.id))
          .delete()
      }
      await trx
        .from('invitations')
        .where('channel_id', channelId)
        .where('invitee_id', String(target.id))
        .where('status', 'PENDING')
        .update({ status: 'REVOKED', responded_at: new Date() })
    })

    this.notifyChannelsChanged([String(target.id)])
    if (membership) await this.notifyMembersChanged(channelId)
    return serialize({ message: `Access revoked for @${target.username}` })
  }

  async kick({ auth, params, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return
    const { username } = await request.validateUsing(inviteChannelMemberValidator)

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })

    const actorMembership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', userId)
      .where('membership_status', 'ACTIVE')
      .first()
    if (!actorMembership) {
      return response.forbidden({
        message: 'Only channel members can kick users',
      })
    }

    const target = await db.from('users').whereRaw('LOWER(username) = LOWER(?)', [username]).first()
    if (!target) return response.notFound({ message: 'User not found' })
    if (String(target.id) === userId) {
      return response.unprocessableEntity({
        message: 'You cannot kick yourself',
      })
    }
    if (String(target.id) === String(channel.owner_id)) {
      return response.forbidden({
        message: 'The channel owner cannot be kicked',
      })
    }

    const targetMembership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', String(target.id))
      .where('membership_status', 'ACTIVE')
      .first()
    if (!targetMembership) {
      return response.notFound({
        message: 'The user is not an active channel member',
      })
    }

    const isOwner = String(channel.owner_id) === userId || actorMembership.role === 'OWNER'
    if (!isOwner && channel.channel_type !== 'PUBLIC') {
      return response.forbidden({
        message: 'Only the channel owner can kick users from a private channel',
      })
    }

    const now = new Date()
    const outcome = await db.transaction(async (trx) => {
      await trx.from('channels').where('id', channelId).forUpdate().first()

      let voteCount = 0
      if (!isOwner) {
        await trx
          .insertQuery()
          .table('kick_votes')
          .insert({
            channel_id: channelId,
            target_user_id: String(target.id),
            voter_user_id: userId,
          })
          .onConflict(['channel_id', 'target_user_id', 'voter_user_id'])
          .ignore()
        const votes = await trx
          .from('kick_votes')
          .join('channel_members', 'channel_members.user_id', 'kick_votes.voter_user_id')
          .where('kick_votes.channel_id', channelId)
          .where('kick_votes.target_user_id', String(target.id))
          .where('channel_members.channel_id', channelId)
          .where('channel_members.membership_status', 'ACTIVE')
          .count('* as total')
          .first()
        voteCount = Number(votes?.total || 0)
      }

      const banned = isOwner || voteCount >= KICK_VOTES_REQUIRED
      if (banned) {
        const activeBan = await trx
          .from('channel_bans')
          .where('channel_id', channelId)
          .where('user_id', String(target.id))
          .whereNull('revoked_at')
          .first()
        if (activeBan) {
          await trx.from('channel_bans').where('id', activeBan.id).update({
            reason: 'Kicked from channel',
            created_by: userId,
          })
        } else {
          await trx
            .insertQuery()
            .table('channel_bans')
            .insert({
              channel_id: channelId,
              user_id: String(target.id),
              reason: 'Kicked from channel',
              created_by: userId,
            })
        }
        await trx
          .from('kick_votes')
          .where('channel_id', channelId)
          .where('target_user_id', String(target.id))
          .delete()
      }

      // A kick always removes the member; only a ban keeps them out
      await trx
        .from('channel_members')
        .where('id', targetMembership.id)
        .update({ membership_status: 'KICKED', left_at: now })
      await trx
        .from('kick_votes')
        .where('channel_id', channelId)
        .where('voter_user_id', String(target.id))
        .delete()
      await trx
        .from('invitations')
        .where('channel_id', channelId)
        .where('invitee_id', String(target.id))
        .where('status', 'PENDING')
        .update({ status: 'REVOKED', responded_at: now })

      return { voteCount, banned }
    })

    this.notifyChannelsChanged([String(target.id)])
    await this.notifyMembersChanged(channelId)
    if (outcome.banned) {
      return serialize({
        message: `@${target.username} was permanently banned from the channel`,
        votes: isOwner ? null : outcome.voteCount,
        banned: true,
      })
    }
    return serialize({
      message: `@${target.username} was kicked from the channel (${outcome.voteCount}/${KICK_VOTES_REQUIRED} votes for a permanent ban)`,
      votes: outcome.voteCount,
      requiredVotes: KICK_VOTES_REQUIRED,
      banned: false,
    })
  }

  async acceptInvitation({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })

    const invitation = await db
      .from('invitations')
      .where('channel_id', channelId)
      .where('invitee_id', userId)
      .where('status', 'PENDING')
      .first()
    if (!invitation) {
      return response.notFound({
        message: 'Pending channel invitation not found',
      })
    }

    const activeBan = await db
      .from('channel_bans')
      .where('channel_id', channelId)
      .where('user_id', userId)
      .whereNull('revoked_at')
      .first()
    if (activeBan) {
      return response.forbidden({
        message: 'The channel owner must restore your access first',
      })
    }

    const membership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', userId)
      .first()

    await db.transaction(async (trx) => {
      await this.activateMembership(trx, channelId, userId, membership)
      await this.acceptPendingInvitations(trx, channelId, userId)
    })

    await this.notifyMembersChanged(channelId)
    return serialize({ message: 'Invitation accepted' })
  }

  async declineInvitation({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return

    const updated = await db
      .from('invitations')
      .where('channel_id', channelId)
      .where('invitee_id', userId)
      .where('status', 'PENDING')
      .update({ status: 'DECLINED', responded_at: new Date() })

    if (!updated) {
      return response.notFound({
        message: 'Pending channel invitation not found',
      })
    }
    return serialize({ message: 'Invitation declined' })
  }

  async messages({ auth, params, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })

    const membership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', userId)
      .where('membership_status', 'ACTIVE')
      .first()
    if (!membership) {
      return response.forbidden({
        message: 'You are not a member of this channel',
      })
    }

    const before = this.getMessageCursor(request.input('before'), response)
    if (before === null) return
    const requestedLimit = Number.parseInt(String(request.input('limit') ?? ''), 10)
    const limit = Number.isNaN(requestedLimit)
      ? MESSAGES_PAGE_SIZE
      : Math.min(Math.max(requestedLimit, 1), MESSAGES_MAX_PAGE_SIZE)

    const query = db
      .from('messages')
      .join('users', 'users.id', 'messages.author_id')
      .where('messages.channel_id', channelId)
      .whereNull('messages.deleted_at')

    if (before) query.where('messages.id', '<', before)

    const rows = await query
      .orderBy('messages.id', 'desc')
      .limit(limit + 1)
      .select(
        'messages.id',
        'messages.content',
        'messages.created_at',
        'messages.author_id',
        'users.display_name'
      )

    const hasMore = rows.length > limit
    const page = rows.slice(0, limit).reverse()
    const mentions = await this.getMentions(page.map((message) => String(message.id)))

    return serialize({
      messages: page.map((message) => ({
        id: String(message.id),
        text: message.content,
        time: new Date(message.created_at).toISOString(),
        author: String(message.author_id) === userId ? 'me' : message.display_name,
        authorId: String(message.author_id),
        mentions: mentions.get(String(message.id)) || [],
      })),
      hasMore,
    })
  }

  async sendMessage({ auth, params, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const channelId = this.getChannelId(params.id, response)
    if (!channelId) return
    const { content } = await request.validateUsing(createMessageValidator)
    if (user.preferredStatus === 'OFFLINE') {
      return response.forbidden({
        message: 'You are offline. Switch to online to send messages',
      })
    }

    await this.removeExpiredChannels()
    const channel = await db.from('channels').where('id', channelId).whereNull('deleted_at').first()
    if (!channel) return response.notFound({ message: 'Channel not found' })

    const membership = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('user_id', userId)
      .where('membership_status', 'ACTIVE')
      .first()
    if (!membership) {
      return response.forbidden({
        message: 'You are not a member of this channel',
      })
    }

    const now = new Date()
    const { message, mentionedUserIds, mentions } = await db.transaction(async (trx) => {
      const [createdMessage] = await trx
        .insertQuery()
        .table('messages')
        .insert({ channel_id: channelId, author_id: userId, content })
        .returning(['id', 'content', 'created_at'])

      const usernames = [
        ...new Set(
          [...content.matchAll(/@([a-zA-Z0-9_]+)/g)].map(([, username]) => username.toLowerCase())
        ),
      ]
      let mentionedUsers: { id: string | number; username: string }[] = []
      if (usernames.length) {
        mentionedUsers = await trx
          .from('users')
          .whereRaw('LOWER(username) = ANY(?)', [usernames])
          .select('id', 'username')

        if (mentionedUsers.length) {
          await trx
            .insertQuery()
            .table('message_mentions')
            .insert(
              mentionedUsers.map((mentionedUser) => ({
                message_id: createdMessage.id,
                mentioned_user_id: mentionedUser.id,
                mentioned_as: mentionedUser.username.toLowerCase(),
              }))
            )
        }
      }

      await trx.from('channels').where('id', channelId).update({ last_activity_at: now })
      // Your own message is never unread for you
      await trx
        .from('channel_members')
        .where('id', membership.id)
        .update({ last_read_message_id: createdMessage.id })

      return {
        message: createdMessage,
        mentionedUserIds: mentionedUsers.map((mentionedUser) => String(mentionedUser.id)),
        mentions: mentionedUsers.map((mentionedUser) => ({
          userId: String(mentionedUser.id),
          as: mentionedUser.username.toLowerCase(),
        })),
      }
    })

    const serializedMessage = {
      id: String(message.id),
      text: message.content,
      time: new Date(message.created_at).toISOString(),
      author: user.displayName,
      authorId: userId,
      mentions,
    }

    const members = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('membership_status', 'ACTIVE')
      .select('user_id')
    const recipients = await presence.filterReachable(
      members.map((member) => String(member.user_id))
    )
    ws.emitToUsers(recipients, 'message:new', {
      channelId,
      channelName: channel.name,
      workspaceId: channel.workspace_id ? String(channel.workspace_id) : null,
      mentionedUserIds,
      message: serializedMessage,
    })

    return response.created(await serialize(serializedMessage))
  }

  private serializeChannel(
    channel: {
      id: string | number | bigint
      name: string
      channel_type: string
      owner_id: string | number | bigint
      workspace_id?: string | number | bigint | null
    },
    userId: string | number | bigint
  ) {
    return {
      id: String(channel.id),
      name: channel.name,
      private: channel.channel_type === 'PRIVATE',
      ownerId: String(channel.owner_id),
      isOwner: String(channel.owner_id) === String(userId),
      workspaceId: channel.workspace_id ? String(channel.workspace_id) : null,
      invited: false,
    }
  }

  private async activateMembership(
    trx: TransactionClientContract,
    channelId: string,
    userId: string,
    membership: { id: string | number; membership_status: string } | null | undefined
  ) {
    if (membership?.membership_status === 'ACTIVE') return
    // Messages sent before joining are not unread for the new member
    const latest = await trx.from('messages').where('channel_id', channelId).max('id as id').first()
    const lastReadMessageId = latest?.id ?? null

    if (membership) {
      await trx.from('channel_members').where('id', membership.id).update({
        membership_status: 'ACTIVE',
        role: 'MEMBER',
        joined_at: new Date(),
        left_at: null,
        last_read_message_id: lastReadMessageId,
      })
      return
    }
    await trx.insertQuery().table('channel_members').insert({
      channel_id: channelId,
      user_id: userId,
      role: 'MEMBER',
      membership_status: 'ACTIVE',
      joined_at: new Date(),
      last_read_message_id: lastReadMessageId,
    })
  }

  private async acceptPendingInvitations(
    trx: TransactionClientContract,
    channelId: string,
    userId: string
  ) {
    await trx
      .from('invitations')
      .where('channel_id', channelId)
      .where('invitee_id', userId)
      .where('status', 'PENDING')
      .update({ status: 'ACCEPTED', responded_at: new Date() })
  }

  private async getMentions(messageIds: string[]) {
    const byMessage = new Map<string, { userId: string; as: string }[]>()
    if (!messageIds.length) return byMessage
    const rows = await db
      .from('message_mentions')
      .join('users', 'users.id', 'message_mentions.mentioned_user_id')
      .whereIn('message_mentions.message_id', messageIds)
      .select(
        'message_mentions.message_id',
        'message_mentions.mentioned_user_id',
        'message_mentions.mentioned_as',
        'users.username'
      )
    for (const row of rows) {
      const key = String(row.message_id)
      const list = byMessage.get(key) || []
      list.push({
        userId: String(row.mentioned_user_id),
        as: String(row.mentioned_as || row.username).toLowerCase(),
      })
      byMessage.set(key, list)
    }
    return byMessage
  }

  private async notifyMembersChanged(channelId: string) {
    const members = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('membership_status', 'ACTIVE')
      .select('user_id')
    ws.emitToUsers(
      members.map((member) => String(member.user_id)),
      'members:changed',
      { channelId }
    )
  }

  private notifyChannelsChanged(userIds: string[]) {
    ws.emitToUsers(userIds, 'channels:changed', {})
  }

  private async getChannelUserIds(channelId: string) {
    const members = await db
      .from('channel_members')
      .where('channel_id', channelId)
      .where('membership_status', 'ACTIVE')
      .select('user_id')
    const invitees = await db
      .from('invitations')
      .where('channel_id', channelId)
      .where('status', 'PENDING')
      .select('invitee_id')
    return [
      ...new Set([
        ...members.map((member) => String(member.user_id)),
        ...invitees.map((invitee) => String(invitee.invitee_id)),
      ]),
    ]
  }

  private getChannelId(value: unknown, response: HttpContext['response']) {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
      response.badRequest({ message: 'Invalid channel ID' })
      return null
    }
    return value
  }

  private getMessageCursor(value: unknown, response: HttpContext['response']) {
    if (value === undefined) return undefined
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
      response.badRequest({ message: 'Invalid message cursor' })
      return null
    }
    return value
  }

  private getWorkspaceId(value: unknown, response: HttpContext['response']) {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
      response.badRequest({ message: 'A valid workspaceId is required' })
      return null
    }
    return value
  }

  private async requireWorkspaceMember(
    workspaceId: string,
    userId: string,
    response: HttpContext['response']
  ) {
    const membership = await db
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .where('user_id', userId)
      .first()
    if (!membership) {
      response.forbidden({ message: 'You are not a member of this workspace' })
      return false
    }
    return true
  }

  private isUniqueViolation(error: unknown) {
    return (error as { code?: string } | null)?.code === PG_UNIQUE_VIOLATION
  }

  private async removeExpiredChannels() {
    const expiresBefore = new Date(Date.now() - CHANNEL_LIFETIME_DAYS * 24 * 60 * 60 * 1000)
    await db
      .from('channels')
      .whereNull('deleted_at')
      .where('last_activity_at', '<=', expiresBefore)
      .update({ deleted_at: new Date() })
  }
}
