import { reactive, toRaw } from 'vue'
import { channelsApi } from '@/services/channelsApi'
import { userStore } from '@/store/userStore'

const MESSAGES_PAGE_SIZE = 30
const TYPING_EXPIRY_MS = 15000

const typingTimers = new Map()

function formatMessage(message) {
  return {
    ...message,
    createdAt: message.time,
    time: new Date(message.time).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    })
  }
}

function initialState() {
  return {
    activeChannel: '',
    membersDialogOpen: false,
    workspaceRailVisible: true,
    workspaces: [],
    activeWorkspaceId: '',
    workspaceActiveChannels: {},
    textChannels: [],
    channelMessages: {},
    channelHasMore: {},
    channelsRevision: 0,
    channelLoading: {},
    channelMembers: {},
    unreadCounts: {},
    typing: {},
    workspaceMembers: {}
  }
}

export const chatStore = reactive({
  ...initialState(),

  reset() {
    typingTimers.forEach(timer => clearTimeout(timer))
    typingTimers.clear()
    // channelsRevision only ever grows: watchers treat any change as
    // "channels changed" and would refetch with a cleared session.
    const { channelsRevision } = this
    Object.assign(this, initialState(), { channelsRevision })
  },

  get sortedChannels() {
    return [...this.textChannels].sort(
      (first, second) =>
        Number(Boolean(second.invited)) - Number(Boolean(first.invited)) ||
        first.name.localeCompare(second.name)
    )
  },

  async loadWorkspaces() {
    this.workspaces = await channelsApi.workspaces()
    if (
      !this.workspaces.some(
        workspace => workspace.id === this.activeWorkspaceId
      )
    ) {
      this.activeWorkspaceId = this.workspaces[0]?.id || ''
    }
    return this.workspaces
  },

  // Refetches the workspace list together with its unread/invitation counters
  async refreshWorkspaceCounts() {
    if (!this.workspaces.length) return
    await this.loadWorkspaces()
  },

  clearWorkspaceCounts() {
    this.workspaces.forEach(workspace => {
      workspace.unreadCount = 0
    })
  },

  // Badge for the workspace rail; the open workspace shows its state in the
  // channel list instead
  workspaceBadge(workspace) {
    if (workspace.id === this.activeWorkspaceId) return null
    if (workspace.invitationCount) {
      return { label: '!', color: 'orange-10' }
    }
    if (workspace.unreadCount) {
      return {
        label: workspace.unreadCount > 99 ? '99+' : workspace.unreadCount,
        color: 'negative'
      }
    }
    return null
  },

  workspacePath(channelName) {
    if (!this.activeWorkspaceId) return '/welcome'
    const targetChannel =
      channelName ||
      this.textChannels.find(channel => channel.id === this.activeChannel)?.name
    return targetChannel
      ? `/workspace/${this.activeWorkspaceId}/chat/${targetChannel}`
      : `/workspace/${this.activeWorkspaceId}`
  },

  setActiveChannel(channelId) {
    this.activeChannel = channelId
    if (channelId) delete this.unreadCounts[channelId]
    if (this.activeWorkspaceId && channelId) {
      this.workspaceActiveChannels[this.activeWorkspaceId] = channelId
    }
  },

  async loadChannels() {
    if (!this.activeWorkspaceId) await this.loadWorkspaces()
    if (!this.activeWorkspaceId) {
      this.textChannels = []
      this.activeChannel = ''
      return this.textChannels
    }
    this.textChannels = await channelsApi.list(this.activeWorkspaceId)
    this.textChannels.forEach(channel => {
      if (!this.channelMessages[channel.id])
        this.channelMessages[channel.id] = []
      if (channel.unreadCount && channel.id !== this.activeChannel) {
        this.unreadCounts[channel.id] = channel.unreadCount
      } else {
        delete this.unreadCounts[channel.id]
      }
    })
    const savedChannel = this.workspaceActiveChannels[this.activeWorkspaceId]
    const preferredChannel = this.textChannels.find(
      channel => channel.id === savedChannel && !channel.invited
    )
    const generalChannel = this.textChannels.find(
      channel => channel.name === 'general' && !channel.invited
    )
    if (preferredChannel) this.setActiveChannel(preferredChannel.id)
    else if (generalChannel) this.setActiveChannel(generalChannel.id)
    else if (
      !this.textChannels.some(channel => channel.id === this.activeChannel)
    ) {
      this.setActiveChannel(
        this.textChannels.find(channel => !channel.invited)?.id || ''
      )
    }
    return this.textChannels
  },

  getMembers(currentUser) {
    if (this.channelMembers[this.activeChannel]) {
      return this.channelMembers[this.activeChannel]
    }

    return [
      {
        id: 'me',
        name: currentUser.shownName,
        username: currentUser.username,
        status: currentUser.status
      }
    ]
  },

  async loadMembers(channelId = this.activeChannel) {
    if (!channelId) return []
    const members = await channelsApi.members(channelId)
    this.channelMembers[channelId] = members.map(member => ({
      id: String(member.id),
      name: member.displayName,
      username: member.username,
      status: member.status.toLowerCase(),
      role: member.role
    }))
    return this.channelMembers[channelId]
  },

  async refreshMembers(channelId) {
    if (channelId === this.activeChannel) {
      await this.loadMembers(channelId)
    } else {
      delete this.channelMembers[channelId]
    }
  },

  async markChannelRead(channelId = this.activeChannel) {
    if (!channelId) return
    const channel = this.textChannels.find(item => item.id === channelId)
    if (!channel || channel.invited) return
    delete this.unreadCounts[channelId]
    await channelsApi.markRead(channelId)
  },

  clearUnread(channelId) {
    delete this.unreadCounts[channelId]
  },

  setUnread(channelId, count) {
    if (count && channelId !== this.activeChannel) {
      this.unreadCounts[channelId] = count
    } else {
      delete this.unreadCounts[channelId]
    }
  },

  // Marks messages up to messageId as read; later ones stay unread
  async markChannelReadUpTo(channelId, messageId) {
    const { lastReadMessageId, unreadCount } = await channelsApi.markRead(
      channelId,
      messageId
    )
    this.setUnread(channelId, unreadCount)
    return lastReadMessageId
  },

  clearAllUnread() {
    this.unreadCounts = {}
  },

  updateUser({ userId, username, displayName }) {
    const id = String(userId)
    const name = displayName || username
    Object.values(this.channelMembers).forEach(members => {
      members.forEach(member => {
        if (member.id !== id) return
        member.name = name
        member.username = username
      })
    })
    Object.values(this.workspaceMembers).forEach(members => {
      members.forEach(member => {
        if (member.id !== id) return
        member.name = name
        member.username = username
      })
    })
    Object.values(this.channelMessages).forEach(messages => {
      messages.forEach(message => {
        if (message.authorId === id && message.author !== 'me') {
          message.author = name
        }
      })
    })
    Object.values(this.typing).forEach(channelTyping => {
      const typer = channelTyping[id]
      if (typer) Object.assign(typer, { name, username })
    })
  },

  openMembersDialog() {
    this.membersDialogOpen = true
  },

  async addMessage(text) {
    const channelId = this.activeChannel
    const channel = this.textChannels.find(item => item.id === channelId)
    if (!channel || channel.invited) {
      throw new Error('Join a channel before sending a message')
    }

    const content = text.trim()
    if (!content) return

    const message = await channelsApi.sendMessage(channelId, content)
    if (!this.channelMessages[channelId]) this.channelMessages[channelId] = []
    if (this.channelMessages[channelId].some(item => item.id === message.id))
      return
    this.channelMessages[channelId].push({
      ...formatMessage(message),
      author: 'me'
    })
  },

  receiveTyping({ channelId, userId, username, displayName, text }) {
    const key = `${channelId}:${userId}`
    clearTimeout(typingTimers.get(key))
    typingTimers.delete(key)

    if (!text) {
      this.clearTyping(channelId, userId)
      return
    }

    if (!this.typing[channelId]) this.typing[channelId] = {}
    this.typing[channelId][userId] = {
      userId: String(userId),
      username,
      name: displayName || username,
      text
    }
    typingTimers.set(
      key,
      setTimeout(() => this.clearTyping(channelId, userId), TYPING_EXPIRY_MS)
    )
  },

  clearTyping(channelId, userId) {
    const key = `${channelId}:${userId}`
    clearTimeout(typingTimers.get(key))
    typingTimers.delete(key)
    const channelTyping = this.typing[channelId]
    if (!channelTyping) return
    delete channelTyping[userId]
    if (!Object.keys(channelTyping).length) delete this.typing[channelId]
  },

  resetTyping() {
    typingTimers.forEach(timer => clearTimeout(timer))
    typingTimers.clear()
    this.typing = {}
  },

  typingUsers(channelId = this.activeChannel) {
    return Object.values(this.typing[channelId] || {})
  },

  // `onScreen`: the chat page of this channel is open in a visible tab
  receiveMessage(
    { channelId, workspaceId, message },
    { onScreen = false } = {}
  ) {
    this.clearTyping(channelId, message.authorId)
    const isMine = String(message.authorId) === String(userStore.id)
    const received = {
      ...formatMessage(message),
      author: isMine ? 'me' : message.author
    }

    if (!isMine && !onScreen) {
      this.unreadCounts[channelId] = (this.unreadCounts[channelId] || 0) + 1
    }
    if (!isMine && workspaceId && workspaceId !== this.activeWorkspaceId) {
      const workspace = this.workspaces.find(item => item.id === workspaceId)
      if (workspace) workspace.unreadCount = (workspace.unreadCount || 0) + 1
    }

    const buffer = this.channelLoading[channelId]
    if (buffer) {
      if (!buffer.some(item => item.id === message.id)) buffer.push(received)
      return
    }

    const messages = this.channelMessages[channelId]
    if (
      messages &&
      this.channelHasMore[channelId] !== undefined &&
      !messages.some(item => item.id === message.id)
    ) {
      messages.push(received)
    }
  },

  updateMemberStatus(userId, status) {
    const lists = [
      ...Object.values(this.channelMembers),
      ...Object.values(this.workspaceMembers)
    ]
    lists.forEach(members => {
      members.forEach(member => {
        if (member.id === String(userId)) member.status = status.toLowerCase()
      })
    })
  },

  async loadMessages(channelId) {
    if (userStore.status === 'offline') return
    const buffer = []
    this.channelLoading[channelId] = buffer
    try {
      const { messages, hasMore } = await channelsApi.messages(channelId, {
        limit: MESSAGES_PAGE_SIZE
      })
      const loaded = messages.map(formatMessage)
      const cached = this.channelMessages[channelId] || []
      const cachedIds = new Set(cached.map(message => message.id))
      const keepCache = loaded.some(message => cachedIds.has(message.id))
      const base = keepCache
        ? [...cached, ...loaded.filter(message => !cachedIds.has(message.id))]
        : loaded
      const baseIds = new Set(base.map(message => message.id))
      this.channelMessages[channelId] = [
        ...base,
        ...buffer.filter(message => !baseIds.has(message.id))
      ]
      if (!keepCache) this.channelHasMore[channelId] = hasMore
    } finally {
      if (toRaw(this.channelLoading[channelId]) === buffer) {
        delete this.channelLoading[channelId]
      }
    }
  },

  async loadOlderMessages(channelId, { onBeforePrepend } = {}) {
    const current = this.channelMessages[channelId] || []
    if (!this.channelHasMore[channelId] || !current.length) return 0

    const before = current[0].id
    const { messages, hasMore } = await channelsApi.messages(channelId, {
      before,
      limit: MESSAGES_PAGE_SIZE
    })

    const latest = this.channelMessages[channelId]
    if (!latest || latest[0]?.id !== before) return 0

    const knownIds = new Set(latest.map(message => message.id))
    const older = messages
      .filter(message => !knownIds.has(message.id))
      .map(formatMessage)
    if (older.length) onBeforePrepend?.()
    this.channelMessages[channelId] = [...older, ...latest]
    this.channelHasMore[channelId] = hasMore
    return older.length
  },

  get activeWorkspace() {
    return (
      this.workspaces.find(
        workspace => workspace.id === this.activeWorkspaceId
      ) || null
    )
  },

  get isWorkspaceOwner() {
    return this.activeWorkspace?.ownerId === String(userStore.id)
  },

  async loadWorkspaceMembers(workspaceId = this.activeWorkspaceId) {
    if (!workspaceId) return []
    const members = await channelsApi.workspaceMembers(workspaceId)
    this.workspaceMembers[workspaceId] = members.map(member => ({
      id: String(member.id),
      name: member.displayName || member.username,
      username: member.username,
      status: member.status.toLowerCase(),
      role: member.role
    }))
    return this.workspaceMembers[workspaceId]
  },

  async refreshWorkspaceMembers(workspaceId) {
    if (this.workspaceMembers[workspaceId]) {
      await this.loadWorkspaceMembers(workspaceId)
    }
  },

  async removeWorkspaceMember(userId) {
    const result = await channelsApi.removeWorkspaceMember(
      this.activeWorkspaceId,
      userId
    )
    await this.loadWorkspaceMembers()
    return result
  },

  async leaveActiveWorkspace() {
    const workspaceId = this.activeWorkspaceId
    if (!workspaceId) return null
    const result = await channelsApi.leaveWorkspace(workspaceId)
    await this.forgetWorkspace(workspaceId)
    return result
  },

  async deleteActiveWorkspace() {
    const workspaceId = this.activeWorkspaceId
    if (!workspaceId) return null
    const result = await channelsApi.deleteWorkspace(workspaceId)
    await this.forgetWorkspace(workspaceId)
    return result
  },

  // Drops local state of a workspace the user is no longer in and switches
  // to another one (or none)
  // `wasActive` is needed when loadWorkspaces() already switched
  // activeWorkspaceId away from the workspace that disappeared
  async forgetWorkspace(
    workspaceId,
    { wasActive = this.activeWorkspaceId === workspaceId } = {}
  ) {
    this.workspaces = this.workspaces.filter(item => item.id !== workspaceId)
    delete this.workspaceMembers[workspaceId]
    delete this.workspaceActiveChannels[workspaceId]
    if (!wasActive) return
    if (!this.workspaces.some(item => item.id === this.activeWorkspaceId)) {
      this.activeWorkspaceId = this.workspaces[0]?.id || ''
    }
    this.textChannels = []
    this.setActiveChannel('')
    if (this.activeWorkspaceId) await this.loadChannels()
  },

  async addWorkspaceMember(username) {
    if (!this.activeWorkspaceId) throw new Error('Open a workspace first')
    return channelsApi.addWorkspaceMember(this.activeWorkspaceId, username)
  },

  async createWorkspace(name) {
    const workspace = await channelsApi.createWorkspace(name)
    this.workspaces.push(workspace)
    this.activeWorkspaceId = workspace.id
    this.textChannels = []
    this.setActiveChannel('')
    await this.loadChannels()
    return workspace
  },

  async selectWorkspace(workspaceId) {
    if (this.workspaces.some(workspace => workspace.id === workspaceId)) {
      if (this.activeWorkspaceId && this.activeChannel) {
        this.workspaceActiveChannels[this.activeWorkspaceId] =
          this.activeChannel
      }
      this.activeWorkspaceId = workspaceId
      this.setActiveChannel('')
      await this.loadChannels()
    }
  },

  async createChannel(name, isPrivate) {
    const channel = await channelsApi.create({
      name,
      type: isPrivate ? 'PRIVATE' : 'PUBLIC',
      workspaceId: this.activeWorkspaceId
    })
    this.textChannels.push(channel)
    this.channelMessages[channel.id] = []
    this.setActiveChannel(channel.id)
    return channel
  },

  async joinChannel(name, isPrivate = false) {
    const channel = await channelsApi.join(
      name,
      isPrivate ? 'PRIVATE' : 'PUBLIC',
      this.activeWorkspaceId
    )
    const index = this.textChannels.findIndex(item => item.id === channel.id)
    if (index === -1) this.textChannels.push(channel)
    else this.textChannels[index] = channel
    if (!this.channelMessages[channel.id]) this.channelMessages[channel.id] = []
    this.setActiveChannel(channel.id)
    return channel
  },

  async leaveActiveChannel() {
    const removedChannel = this.activeChannel
    if (!removedChannel) return null
    await channelsApi.leave(removedChannel)
    delete this.channelMessages[removedChannel]
    delete this.channelHasMore[removedChannel]
    this.setActiveChannel('')
    await this.loadChannels()
    return (
      this.textChannels.find(channel => channel.id === this.activeChannel) ||
      null
    )
  },

  async deleteActiveChannel() {
    const removedChannel = this.activeChannel
    if (!removedChannel) return null
    await channelsApi.delete(removedChannel)
    delete this.channelMessages[removedChannel]
    delete this.channelHasMore[removedChannel]
    this.setActiveChannel('')
    await this.loadChannels()
    return (
      this.textChannels.find(channel => channel.id === this.activeChannel) ||
      null
    )
  },

  async acceptInvitation(channel) {
    await channelsApi.acceptInvitation(channel.id)
    await this.loadChannels()
    const acceptedChannel = this.textChannels.find(
      item => item.id === channel.id
    )
    if (acceptedChannel) this.setActiveChannel(acceptedChannel.id)
    return acceptedChannel || null
  },

  async declineInvitation(channel) {
    await channelsApi.declineInvitation(channel.id)
    this.textChannels = this.textChannels.filter(item => item.id !== channel.id)
    if (this.activeChannel === channel.id) {
      this.setActiveChannel(
        this.textChannels.find(item => !item.invited)?.id || ''
      )
    }
  },

  async inviteMember(username) {
    const channel = this.textChannels.find(
      item => item.id === this.activeChannel
    )
    if (!channel) throw new Error('Open a channel first')
    return channelsApi.invite(channel.id, username)
  },

  async revokeMember(username) {
    const channel = this.textChannels.find(
      item => item.id === this.activeChannel
    )
    if (!channel) throw new Error('Open a channel first')
    return channelsApi.revoke(channel.id, username)
  },

  async kickMember(username) {
    const channel = this.textChannels.find(
      item => item.id === this.activeChannel
    )
    if (!channel) throw new Error('Open a channel first')
    return channelsApi.kick(channel.id, username)
  },

  async quitChannel() {
    if (!this.activeChannel) throw new Error('Open a channel first')
    return this.deleteActiveChannel()
  }
})
