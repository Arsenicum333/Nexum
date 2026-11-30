import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ws from '#services/ws'
import { addWorkspaceMemberValidator, createWorkspaceValidator } from '#validators/workspace'

export default class WorkspacesController {
  async index({ auth, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    // Counters for the workspace rail badges: unread messages from other
    // people and pending channel invitations
    const workspaces = await db
      .from('workspaces')
      .join('workspace_members', 'workspace_members.workspace_id', 'workspaces.id')
      .where('workspace_members.user_id', userId)
      .select(
        'workspaces.id',
        'workspaces.name',
        'workspaces.owner_id as ownerId',
        db.raw(
          `(SELECT COUNT(*) FROM messages
            JOIN channels ON channels.id = messages.channel_id
            JOIN channel_members ON channel_members.channel_id = messages.channel_id
            WHERE channels.workspace_id = workspaces.id
              AND channels.deleted_at IS NULL
              AND channel_members.user_id = ?
              AND channel_members.membership_status = 'ACTIVE'
              AND messages.deleted_at IS NULL
              AND messages.author_id <> ?
              AND messages.id > COALESCE(channel_members.last_read_message_id, 0))::int AS unread_count`,
          [userId, userId]
        ),
        db.raw(
          `(SELECT COUNT(*) FROM invitations
            JOIN channels ON channels.id = invitations.channel_id
            WHERE channels.workspace_id = workspaces.id
              AND channels.deleted_at IS NULL
              AND invitations.invitee_id = ?
              AND invitations.status = 'PENDING')::int AS invitation_count`,
          [userId]
        )
      )
      .orderBy('workspaces.name')

    return serialize(
      workspaces.map((workspace) => ({
        id: String(workspace.id),
        name: workspace.name,
        ownerId: String(workspace.ownerId),
        unreadCount: Number(workspace.unread_count || 0),
        invitationCount: Number(workspace.invitation_count || 0),
      }))
    )
  }

  async store({ auth, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { name } = await request.validateUsing(createWorkspaceValidator)

    try {
      const workspace = await db.transaction(async (trx) => {
        const [createdWorkspace] = await trx
          .insertQuery()
          .table('workspaces')
          .insert({ name, owner_id: String(user.id) })
          .returning(['id', 'name', 'owner_id as ownerId'])

        await trx
          .insertQuery()
          .table('workspace_members')
          .insert({
            workspace_id: createdWorkspace.id,
            user_id: String(user.id),
            role: 'OWNER',
          })

        return createdWorkspace
      })

      return response.created(
        await serialize({
          id: String(workspace.id),
          name: workspace.name,
          ownerId: String(workspace.ownerId),
        })
      )
    } catch (error) {
      if ((error as { code?: string } | null)?.code === '23505') {
        return response.conflict({
          message: 'A workspace with this name already exists',
        })
      }
      throw error
    }
  }

  async addMember({ auth, params, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const workspaceId = String(params.id)
    if (!/^[1-9]\d*$/.test(workspaceId)) {
      return response.badRequest({ message: 'Invalid workspace ID' })
    }
    const { username } = await request.validateUsing(addWorkspaceMemberValidator)

    const actorMembership = await db
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .where('user_id', String(user.id))
      .first()
    if (!actorMembership) {
      return response.forbidden({
        message: 'You are not a member of this workspace',
      })
    }

    const invitee = await db
      .from('users')
      .whereRaw('LOWER(username) = LOWER(?)', [username])
      .first()
    if (!invitee) return response.notFound({ message: 'User not found' })

    const [added] = await db
      .insertQuery()
      .table('workspace_members')
      .insert({
        workspace_id: workspaceId,
        user_id: String(invitee.id),
        role: 'MEMBER',
      })
      .onConflict(['workspace_id', 'user_id'])
      .ignore()
      .returning(['id'])
    if (!added) {
      return response.conflict({
        message: `@${invitee.username} is already in this workspace`,
      })
    }

    ws.emitToUsers([String(invitee.id)], 'workspaces:changed', {})
    const members = await db
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .select('user_id')
    ws.emitToUsers(
      members.map((member) => String(member.user_id)),
      'workspace-members:changed',
      { workspaceId }
    )
    return response.created(
      await serialize({
        message: `@${invitee.username} was added to the workspace`,
        username: invitee.username,
      })
    )
  }

  async members({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const workspaceId = this.getWorkspaceId(params.id, response)
    if (!workspaceId) return
    const workspace = await this.findWorkspace(workspaceId)
    if (!workspace) return response.notFound({ message: 'Workspace not found' })
    if (!(await this.isMember(workspaceId, String(user.id)))) {
      return response.forbidden({ message: 'You are not a member of this workspace' })
    }

    const members = await db
      .from('workspace_members as membership')
      .join('users', 'users.id', 'membership.user_id')
      .where('membership.workspace_id', workspaceId)
      .select('users.id', 'users.username', 'users.display_name', 'users.status', 'membership.role')
      .orderBy('users.username')

    return serialize(
      members.map((member) => ({
        id: String(member.id),
        username: member.username,
        displayName: member.display_name,
        status: member.status,
        role: member.role,
      }))
    )
  }

  async removeMember({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const workspaceId = this.getWorkspaceId(params.id, response)
    if (!workspaceId) return
    const targetId = String(params.userId)
    if (!/^[1-9]\d*$/.test(targetId)) {
      return response.badRequest({ message: 'Invalid user ID' })
    }

    const workspace = await this.findWorkspace(workspaceId)
    if (!workspace) return response.notFound({ message: 'Workspace not found' })
    if (String(workspace.owner_id) !== String(user.id)) {
      return response.forbidden({ message: 'Only the workspace owner can remove members' })
    }
    if (targetId === String(user.id)) {
      return response.unprocessableEntity({
        message: 'The workspace owner cannot remove themselves; delete the workspace instead',
      })
    }
    if (!(await this.isMember(workspaceId, targetId))) {
      return response.notFound({ message: 'This user is not in the workspace' })
    }

    const target = await db.from('users').where('id', targetId).first()
    const detached = await db.transaction((trx) => this.detachMember(trx, workspaceId, targetId))
    await this.notifyDetached(workspaceId, targetId, detached)

    return serialize({ message: `@${target?.username} was removed from the workspace` })
  }

  async leave({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const workspaceId = this.getWorkspaceId(params.id, response)
    if (!workspaceId) return

    const workspace = await this.findWorkspace(workspaceId)
    if (!workspace) return response.notFound({ message: 'Workspace not found' })
    if (String(workspace.owner_id) === userId) {
      return response.forbidden({
        message: 'The workspace owner cannot leave; delete the workspace instead',
      })
    }
    if (!(await this.isMember(workspaceId, userId))) {
      return response.forbidden({ message: 'You are not a member of this workspace' })
    }

    const detached = await db.transaction((trx) => this.detachMember(trx, workspaceId, userId))
    await this.notifyDetached(workspaceId, userId, detached)

    return serialize({ message: `You left ${workspace.name}` })
  }

  async destroy({ auth, params, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const workspaceId = this.getWorkspaceId(params.id, response)
    if (!workspaceId) return

    const workspace = await this.findWorkspace(workspaceId)
    if (!workspace) return response.notFound({ message: 'Workspace not found' })
    if (String(workspace.owner_id) !== String(user.id)) {
      return response.forbidden({ message: 'Only the workspace owner can delete it' })
    }

    const members = await db
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .select('user_id')
    // Channels, memberships and messages are removed by ON DELETE CASCADE.
    await db.from('workspaces').where('id', workspaceId).delete()

    const memberIds = members.map((member) => String(member.user_id))
    ws.emitToUsers(memberIds, 'workspaces:changed', {})
    ws.emitToUsers(memberIds, 'channels:changed', {})
    return serialize({ message: `${workspace.name} was deleted` })
  }

  /**
   * Removes a user from a workspace together with everything tied to it:
   * channels they own are closed (same as /quit), their other channel
   * memberships end, and their pending invitations and kick votes are dropped.
   */
  private async detachMember(trx: TransactionClientContract, workspaceId: string, userId: string) {
    const now = new Date()
    const channels = await trx
      .from('channels')
      .where('workspace_id', workspaceId)
      .whereNull('deleted_at')
      .select('id', 'owner_id')
    const channelIds = channels.map((channel) => String(channel.id))
    const ownedChannelIds = channels
      .filter((channel) => String(channel.owner_id) === userId)
      .map((channel) => String(channel.id))

    let joinedChannelIds: string[] = []
    if (channelIds.length) {
      const memberships = await trx
        .from('channel_members')
        .whereIn('channel_id', channelIds)
        .where('user_id', userId)
        .where('membership_status', 'ACTIVE')
        .select('channel_id')
      joinedChannelIds = memberships
        .map((membership) => String(membership.channel_id))
        .filter((channelId) => !ownedChannelIds.includes(channelId))

      if (ownedChannelIds.length) {
        await trx.from('channels').whereIn('id', ownedChannelIds).update({ deleted_at: now })
      }
      await trx
        .from('channel_members')
        .whereIn('channel_id', channelIds)
        .where('user_id', userId)
        .where('membership_status', 'ACTIVE')
        .update({ membership_status: 'LEFT', left_at: now })
      await trx
        .from('kick_votes')
        .whereIn('channel_id', channelIds)
        .where('voter_user_id', userId)
        .delete()
      await trx
        .from('invitations')
        .whereIn('channel_id', channelIds)
        .where('invitee_id', userId)
        .where('status', 'PENDING')
        .update({ status: 'REVOKED', responded_at: now })
    }

    await trx
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .where('user_id', userId)
      .delete()

    return { ownedChannelIds, joinedChannelIds }
  }

  private async notifyDetached(
    workspaceId: string,
    userId: string,
    { ownedChannelIds, joinedChannelIds }: { ownedChannelIds: string[]; joinedChannelIds: string[] }
  ) {
    ws.emitToUsers([userId], 'workspaces:changed', {})
    ws.emitToUsers([userId], 'channels:changed', {})

    const remaining = await db
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .select('user_id')
    const remainingIds = remaining.map((member) => String(member.user_id))
    ws.emitToUsers(remainingIds, 'workspace-members:changed', { workspaceId })
    if (ownedChannelIds.length) ws.emitToUsers(remainingIds, 'channels:changed', {})

    for (const channelId of joinedChannelIds) {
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
  }

  private findWorkspace(workspaceId: string) {
    return db.from('workspaces').where('id', workspaceId).first()
  }

  private async isMember(workspaceId: string, userId: string) {
    const membership = await db
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .where('user_id', userId)
      .first()
    return Boolean(membership)
  }

  private getWorkspaceId(value: unknown, response: HttpContext['response']) {
    const workspaceId = String(value)
    if (!/^[1-9]\d*$/.test(workspaceId)) {
      response.badRequest({ message: 'Invalid workspace ID' })
      return null
    }
    return workspaceId
  }
}
