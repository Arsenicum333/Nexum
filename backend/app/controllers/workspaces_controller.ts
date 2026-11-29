import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ws from '#services/ws'
import {
  addWorkspaceMemberValidator,
  createWorkspaceValidator
} from '#validators/workspace'

export default class WorkspacesController {
  async index({ auth, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const workspaces = await db
      .from('workspaces')
      .join(
        'workspace_members',
        'workspace_members.workspace_id',
        'workspaces.id'
      )
      .where('workspace_members.user_id', String(user.id))
      .select(
        'workspaces.id',
        'workspaces.name',
        'workspaces.owner_id as ownerId'
      )
      .orderBy('workspaces.name')

    return serialize(
      workspaces.map(workspace => ({
        id: String(workspace.id),
        name: workspace.name,
        ownerId: String(workspace.ownerId)
      }))
    )
  }

  async store({ auth, request, response, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { name } = await request.validateUsing(createWorkspaceValidator)

    try {
      const workspace = await db.transaction(async trx => {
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
            role: 'OWNER'
          })

        return createdWorkspace
      })

      return response.created(
        await serialize({
          id: String(workspace.id),
          name: workspace.name,
          ownerId: String(workspace.ownerId)
        })
      )
    } catch (error) {
      if ((error as { code?: string } | null)?.code === '23505') {
        return response.conflict({
          message: 'A workspace with this name already exists'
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
    const { username } = await request.validateUsing(
      addWorkspaceMemberValidator
    )

    const actorMembership = await db
      .from('workspace_members')
      .where('workspace_id', workspaceId)
      .where('user_id', String(user.id))
      .first()
    if (!actorMembership) {
      return response.forbidden({
        message: 'You are not a member of this workspace'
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
        role: 'MEMBER'
      })
      .onConflict(['workspace_id', 'user_id'])
      .ignore()
      .returning(['id'])
    if (!added) {
      return response.conflict({
        message: `@${invitee.username} is already in this workspace`
      })
    }

    ws.emitToUsers([String(invitee.id)], 'workspaces:changed', {})
    return response.created(
      await serialize({
        message: `@${invitee.username} was added to the workspace`,
        username: invitee.username
      })
    )
  }
}
