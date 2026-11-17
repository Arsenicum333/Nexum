import { io } from 'socket.io-client'
import { API_URL, getToken } from './authApi'

let socket

export const socketService = {
  connect({ onMessage, onChannelsChanged, onStatusChanged, onReconnect }) {
    if (socket) return
    socket = io(new URL(API_URL).origin, {
      auth: callback => callback({ token: getToken() })
    })
    socket.on('message:new', onMessage)
    socket.on('channels:changed', onChannelsChanged)
    socket.on('status:changed', onStatusChanged)
    socket.io.on('reconnect', onReconnect)
  },

  disconnect() {
    socket?.disconnect()
    socket = undefined
  }
}
