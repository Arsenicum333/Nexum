import db from '@adonisjs/lucid/services/db'
import ws from '#services/ws'

export type UserStatus = 'ONLINE' | 'OFFLINE' | 'DND'

class Presence {
  private manualOffline = new Set<string>()

  async setStatus(userId: string, status: UserStatus, manual = false) {
    if (manual) {
      if (status === 'OFFLINE') this.manualOffline.add(userId)
      else this.manualOffline.delete(userId)
    }

    const updated = await db
      .from('users')
      .where('id', userId)
      .whereNot('status', status)
      .update({ status })
    if (!updated) return

    ws.emitToUsers(await this.getRelatedUserIds(userId), 'status:changed', {
      userId,
      status,
      changedAt: new Date().toISOString(),
    })
  }

  async connected(userId: string) {
    const user = await db.from('users').where('id', userId).first()
    if (user?.status === 'OFFLINE' && !this.manualOffline.has(userId)) {
      await this.setStatus(userId, 'ONLINE')
    }
  }

  async filterReachable(userIds: string[]) {
    if (!userIds.length) return []
    const rows = await db
      .from('users')
      .whereIn('id', userIds)
      .whereNot('status', 'OFFLINE')
      .select('id')
    return rows.map((row) => String(row.id))
  }

  async disconnected(userId: string) {
    const user = await db.from('users').where('id', userId).first()
    if (user?.status === 'ONLINE') await this.setStatus(userId, 'OFFLINE')
  }

  async resetOnline() {
    await db.from('users').where('status', 'ONLINE').update({ status: 'OFFLINE' })
  }


  // Everyone who can see this user: members of shared channels and of
  // shared workspaces, plus the user themselves (for their other tabs)
  async getRelatedUserIds(userId: string) {
    const channelPeers = await db
      .from('channel_members as mine')
      .join('channel_members as others', 'others.channel_id', 'mine.channel_id')
      .join('channels', 'channels.id', 'mine.channel_id')
      .where('mine.user_id', userId)
      .where('mine.membership_status', 'ACTIVE')
      .where('others.membership_status', 'ACTIVE')
      .whereNull('channels.deleted_at')
      .distinct('others.user_id')
    const workspacePeers = await db
      .from('workspace_members as mine')
      .join('workspace_members as others', 'others.workspace_id', 'mine.workspace_id')
      .where('mine.user_id', userId)
      .distinct('others.user_id')

    return [
      ...new Set([
        userId,
        ...channelPeers.map((row) => String(row.user_id)),
        ...workspacePeers.map((row) => String(row.user_id)),
      ]),
    ]
  }
}

const presence = new Presence()
export default presence
