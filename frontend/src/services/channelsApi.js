import { request } from './authApi'

export const channelsApi = {
  workspaces() {
    return request('/workspaces')
  },

  createWorkspace(name) {
    return request('/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name })
    })
  },

  workspaceMembers(workspaceId) {
    return request(`/workspaces/${workspaceId}/members`)
  },

  removeWorkspaceMember(workspaceId, userId) {
    return request(`/workspaces/${workspaceId}/members/${userId}`, {
      method: 'DELETE'
    })
  },

  leaveWorkspace(workspaceId) {
    return request(`/workspaces/${workspaceId}/leave`, { method: 'POST' })
  },

  deleteWorkspace(workspaceId) {
    return request(`/workspaces/${workspaceId}`, { method: 'DELETE' })
  },

  addWorkspaceMember(workspaceId, username) {
    return request(`/workspaces/${workspaceId}/members`, {
      method: 'POST',
      body: JSON.stringify({ username })
    })
  },

  list(workspaceId) {
    return request(`/channels?workspaceId=${encodeURIComponent(workspaceId)}`)
  },

  create({ name, type, workspaceId }) {
    return request('/channels', {
      method: 'POST',
      body: JSON.stringify({ name, type, workspaceId })
    })
  },

  join(name, type = 'PUBLIC', workspaceId) {
    return request('/channels/join', {
      method: 'POST',
      body: JSON.stringify({ name, type, workspaceId })
    })
  },

  markRead(channelId, messageId) {
    return request(`/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify(messageId ? { messageId } : {})
    })
  },

  members(channelId) {
    return request(`/channels/${channelId}/members`)
  },

  leave(channelId) {
    return request(`/channels/${channelId}/leave`, { method: 'POST' })
  },

  delete(channelId) {
    return request(`/channels/${channelId}`, { method: 'DELETE' })
  },

  invite(channelId, username) {
    return request(`/channels/${channelId}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ username })
    })
  },

  revoke(channelId, username) {
    return request(`/channels/${channelId}/revocations`, {
      method: 'POST',
      body: JSON.stringify({ username })
    })
  },

  kick(channelId, username) {
    return request(`/channels/${channelId}/kicks`, {
      method: 'POST',
      body: JSON.stringify({ username })
    })
  },

  acceptInvitation(channelId) {
    return request(`/channels/${channelId}/invitations/accept`, {
      method: 'POST'
    })
  },

  declineInvitation(channelId) {
    return request(`/channels/${channelId}/invitations/decline`, {
      method: 'POST'
    })
  },

  messages(channelId, { before, limit } = {}) {
    const params = new URLSearchParams()
    if (before) params.set('before', before)
    if (limit) params.set('limit', String(limit))
    const query = params.toString()
    return request(
      `/channels/${channelId}/messages${query ? `?${query}` : ''}`
    )
  },

  sendMessage(channelId, content) {
    return request(`/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content })
    })
  }
}
