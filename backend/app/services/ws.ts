import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import app from '@adonisjs/core/services/app'
import { Secret } from '@adonisjs/core/helpers'
import User from '#models/user'

class Ws {
  io?: Server

  boot(httpServer: HttpServer) {
    if (this.io) return

    this.io = new Server(httpServer, {
      cors: { origin: app.inDev ? true : [] },
    })

    this.io.use(async (socket, next) => {
      const token = socket.handshake.auth?.token
      if (typeof token !== 'string' || !token) return next(new Error('Unauthorized'))

      try {
        const accessToken = await User.accessTokens.verify(new Secret(token))
        if (!accessToken) return next(new Error('Unauthorized'))
        socket.data.userId = String(accessToken.tokenableId)
        next()
      } catch {
        next(new Error('Unauthorized'))
      }
    })

    this.io.on('connection', (socket) => {
      socket.join(this.room(socket.data.userId))
    })
  }

  emitToUsers(userIds: string[], event: string, payload: unknown) {
    if (!this.io || !userIds.length) return
    this.io.to(userIds.map((userId) => this.room(userId))).emit(event, payload)
  }

  private room(userId: string) {
    return `user:${userId}`
  }
}

const ws = new Ws()
export default ws
