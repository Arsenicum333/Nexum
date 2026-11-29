import { io } from 'socket.io-client'
import { API_URL, getToken } from './authApi'

let socket

export const socketService = {
  connect({
    onMessage,
    onChannelsChanged,
    onWorkspacesChanged,
    onStatusChanged,
    onTyping,
    onReconnect
  }) {
    if (socket) return
    socket = io(new URL(API_URL).origin, {
      auth: callback => callback({ token: getToken() })
    })
    socket.on('message:new', onMessage)
    socket.on('channels:changed', onChannelsChanged)
    socket.on('workspaces:changed', onWorkspacesChanged)
    socket.on('status:changed', onStatusChanged)
    socket.on('typing', onTyping)
    socket.io.on('reconnect', onReconnect)
  },

  sendTyping(channelId, text) {
    socket?.emit('typing', { channelId: String(channelId), text })
  },

  disconnect() {
    socket?.disconnect()
    socket = undefined
  }
}
