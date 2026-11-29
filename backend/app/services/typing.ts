import type { Socket } from 'socket.io'
import db from '@adonisjs/lucid/services/db'
import ws from '#services/ws'

const MAX_DRAFT_LENGTH = 4000

interface TypingPayload {
  channelId?: unknown
  text?: unknown
}

class Typing {
  async handle(socket: Socket, payload: TypingPayload) {
    const userId: string = socket.data.userId
    const channelId = typeof payload?.channelId === 'string' ? payload.channelId : ''
    if (!/^[1-9]\d*$/.test(channelId)) return
    const text = typeof payload?.text === 'string' ? payload.text.slice(0, MAX_DRAFT_LENGTH) : ''

    const previousChannelId: string | undefined = socket.data.typingChannelId
    if (previousChannelId && previousChannelId !== channelId) {
      await this.broadcast(userId, previousChannelId, '')
    }
    socket.data.typingChannelId = text ? channelId : undefined

    await this.broadcast(userId, channelId, text)
  }

  async stop(socket: Socket) {
    const channelId: string | undefined = socket.data.typingChannelId
    if (!channelId) return
    socket.data.typingChannelId = undefined
    await this.broadcast(socket.data.userId, channelId, '')
  }

  private async broadcast(userId: string, channelId: string, text: string) {
    const members = await db
      .from('channel_members as membership')
      .join('channels', 'channels.id', 'membership.channel_id')
      .join('users', 'users.id', 'membership.user_id')
      .where('membership.channel_id', channelId)
      .where('membership.membership_status', 'ACTIVE')
      .whereNull('channels.deleted_at')
      .select('users.id', 'users.status', 'users.username', 'users.display_name')

    const sender = members.find((member) => String(member.id) === userId)
    if (!sender) return
    if (text && sender.status === 'OFFLINE') return

    const recipients = members
      .filter((member) => String(member.id) !== userId && member.status !== 'OFFLINE')
      .map((member) => String(member.id))

    ws.emitToUsers(recipients, 'typing', {
      channelId,
      userId,
      username: sender.username,
      displayName: sender.display_name,
      text,
    })
  }
}

const typing = new Typing()
export default typing
