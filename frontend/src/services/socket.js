import { io } from 'socket.io-client'
import { API_URL, getToken } from './authApi'

let socket

export const socketService = {
  connect({ onMessage, onReconnect }) {
    if (socket) return
    socket = io(new URL(API_URL).origin, {
      auth: callback => callback({ token: getToken() })
    })
    socket.on('message:new', onMessage)
    socket.io.on('reconnect', onReconnect)
  },

  disconnect() {
    socket?.disconnect()
    socket = undefined
  }
}
