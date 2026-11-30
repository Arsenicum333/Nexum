import { reactive } from 'vue'
import { userStore } from '@/store/userStore'
import { authApi } from '@/services/authApi'

const MAX_NOTIFICATIONS = 50
const PREVIEW_LENGTH = 100

let nextId = 1

function buildNotification(
  { channelId, channelName, workspaceId, message },
  mentioned
) {
  return {
    channelId: String(channelId),
    messageId: message.id,
    mentioned,
    title: mentioned
      ? `${message.author} mentioned you in #${channelName}`
      : `${message.author} in #${channelName}`,
    text: preview(message.text),
    time: new Date(message.time).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    }),
    to: workspaceId
      ? `/workspace/${workspaceId}/chat/${channelName}`
      : `/chat/${channelName}`
  }
}

function preview(text) {
  const singleLine = text.replace(/\s+/g, ' ').trim()
  return singleLine.length > PREVIEW_LENGTH
    ? `${singleLine.slice(0, PREVIEW_LENGTH - 1)}…`
    : singleLine
}

export const notificationStore = reactive({
  items: [],

  get unreadCount() {
    return this.items.filter(item => !item.read).length
  },

  fromMessage(payload) {
    const { mentionedUserIds, message } = payload
    const userId = String(userStore.id)
    if (String(message.authorId) === userId) return null
    if (userStore.notificationMode === 'off') return null

    const mentioned = (mentionedUserIds || []).includes(userId)
    if (userStore.notificationMode === 'mentions' && !mentioned) return null

    return buildNotification(payload, mentioned)
  },

  // Loads unread messages from the server, so the list survives reloads.
  // Items already marked read in this session stay read.
  async load() {
    const feed = await authApi.notificationFeed()
    const readIds = new Set(
      this.items.filter(item => item.read).map(item => item.messageId)
    )
    this.items = feed.slice(0, MAX_NOTIFICATIONS).map(entry => ({
      id: nextId++,
      read: readIds.has(entry.message.id),
      ...buildNotification(entry, entry.mentioned)
    }))
  },

  add(notification) {
    if (this.items.some(item => item.messageId === notification.messageId))
      return
    this.items.unshift({ id: nextId++, read: false, ...notification })
    this.items.splice(MAX_NOTIFICATIONS)
  },

  markRead(id) {
    const item = this.items.find(notification => notification.id === id)
    if (item) item.read = true
  },

  markReadUpTo(channelId, lastReadMessageId) {
    if (!lastReadMessageId) return
    const lastRead = BigInt(lastReadMessageId)
    this.items.forEach(item => {
      if (
        item.channelId === String(channelId) &&
        BigInt(item.messageId) <= lastRead
      ) {
        item.read = true
      }
    })
  },

  remove(ids) {
    const removed = new Set(ids)
    this.items = this.items.filter(item => !removed.has(item.id))
  },

  markChannelRead(channelId) {
    this.items.forEach(item => {
      if (item.channelId === String(channelId)) item.read = true
    })
  },

  markAllRead() {
    this.items.forEach(item => {
      item.read = true
    })
  },

  clear() {
    this.items = []
  }
})
