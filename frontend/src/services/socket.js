import { io } from 'socket.io-client'
import { API_URL, getToken } from './authApi'

let socket

export const socketService = {
  /**
   * @param {object} options
   * @param {Record<string, Function>} options.events server event -> handler
   * @param {Function} [options.onReconnect] after an automatic reconnect
   * @param {Function} [options.onServerDisconnect] the server closed the
   *   connection on purpose (e.g. the access token was revoked); socket.io
   *   does not reconnect by itself in that case
   */
  connect({ events = {}, onReconnect, onServerDisconnect }) {
    if (socket) return
    socket = io(new URL(API_URL).origin, {
      auth: callback => callback({ token: getToken() })
    })
    Object.entries(events).forEach(([event, handler]) => {
      socket.on(event, handler)
    })
    if (onReconnect) socket.io.on('reconnect', onReconnect)
    socket.on('disconnect', reason => {
      if (reason === 'io server disconnect') onServerDisconnect?.()
    })
  },

  reconnect() {
    socket?.connect()
  },

  sendTyping(channelId, text) {
    socket?.emit('typing', { channelId: String(channelId), text })
  },

  disconnect() {
    socket?.disconnect()
    socket = undefined
  }
}
