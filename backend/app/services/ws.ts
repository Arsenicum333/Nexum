import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import app from '@adonisjs/core/services/app'
import { Secret } from '@adonisjs/core/helpers'
import logger from '@adonisjs/core/services/logger'
import type { Socket } from 'socket.io'
import User from '#models/user'

interface PresenceHandlers {
  connected(userId: string): Promise<void>
  disconnected(userId: string): Promise<void>
}

interface TypingHandlers {
  handle(socket: Socket, payload: unknown): Promise<void>
  stop(socket: Socket): Promise<void>
}

class Ws {
  io?: Server

  boot(httpServer: HttpServer, presence: PresenceHandlers, typing: TypingHandlers) {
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

    this.io.on('connection', async (socket) => {
      const userId: string = socket.data.userId
      const room = this.room(userId)
      socket.join(room)

      try {
        await presence.connected(userId)
      } catch (error) {
        logger.error({ err: error }, 'Failed to update presence on connect')
      }

      socket.on('typing', async (payload) => {
        try {
          await typing.handle(socket, payload)
        } catch (error) {
          logger.error({ err: error }, 'Failed to broadcast typing state')
        }
      })

      socket.on('disconnect', async () => {
        try {
          await typing.stop(socket)
        } catch (error) {
          logger.error({ err: error }, 'Failed to clear typing state')
        }

        try {
          const remaining = await this.io?.in(room).fetchSockets()
          if (!remaining?.length) await presence.disconnected(userId)
        } catch (error) {
          logger.error({ err: error }, 'Failed to update presence on disconnect')
        }
      })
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
