import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { Secret } from '@adonisjs/core/helpers'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { Socket } from 'socket.io'
import User from '#models/user'
import { allowedOrigins } from '#config/cors'

interface PresenceHandlers {
  connected(userId: string): Promise<void>
  disconnected(userId: string): Promise<void>
}

interface TypingHandlers {
  handle(socket: Socket, payload: unknown): Promise<void>
  stop(socket: Socket): Promise<void>
}

// How often connected sockets are checked against the access tokens table
const TOKEN_CHECK_INTERVAL_MS = 5 * 60 * 1000

class Ws {
  io?: Server
  private tokenCheckTimer?: NodeJS.Timeout

  boot(httpServer: HttpServer, presence: PresenceHandlers, typing: TypingHandlers) {
    if (this.io) return

    this.io = new Server(httpServer, {
      cors: { origin: allowedOrigins },
    })

    this.io.use(async (socket, next) => {
      const token = socket.handshake.auth?.token
      if (typeof token !== 'string' || !token) return next(new Error('Unauthorized'))

      try {
        const accessToken = await User.accessTokens.verify(new Secret(token))
        if (!accessToken) return next(new Error('Unauthorized'))
        socket.data.userId = String(accessToken.tokenableId)
        socket.data.tokenId = String(accessToken.identifier)
        next()
      } catch {
        next(new Error('Unauthorized'))
      }
    })

    this.io.on('connection', async (socket) => {
      const userId: string = socket.data.userId
      const room = this.room(userId)
      socket.join([room, this.tokenRoom(socket.data.tokenId)])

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

    this.tokenCheckTimer = setInterval(() => {
      this.disconnectRevokedTokens().catch((error) => {
        logger.error({ err: error }, 'Failed to check socket access tokens')
      })
    }, TOKEN_CHECK_INTERVAL_MS)
    this.tokenCheckTimer.unref()
  }

  async isConnected(userId: string) {
    if (!this.io) return false
    const sockets = await this.io.in(this.room(userId)).fetchSockets()
    return sockets.length > 0
  }

  // Closes every socket opened with this access token, e.g. right after logout
  disconnectToken(tokenId: string) {
    this.io?.in(this.tokenRoom(tokenId)).disconnectSockets(true)
  }

  // Sockets only verify the token on connect, so periodically drop the ones
  // whose token was deleted or has expired since then
  private async disconnectRevokedTokens() {
    if (!this.io) return
    const sockets = await this.io.fetchSockets()
    const tokenIds = [...new Set(sockets.map((socket) => String(socket.data.tokenId)))]
    if (!tokenIds.length) return

    const validTokens = await db
      .from('auth_access_tokens')
      .whereIn('id', tokenIds)
      .where((query) => {
        query.whereNull('expires_at').orWhere('expires_at', '>', new Date())
      })
      .select('id')
    const valid = new Set(validTokens.map((token) => String(token.id)))
    for (const tokenId of tokenIds) {
      if (!valid.has(tokenId)) this.disconnectToken(tokenId)
    }
  }

  emitToUsers(userIds: string[], event: string, payload: unknown) {
    if (!this.io || !userIds.length) return
    this.io.to(userIds.map((userId) => this.room(userId))).emit(event, payload)
  }

  private room(userId: string) {
    return `user:${userId}`
  }

  private tokenRoom(tokenId: string) {
    return `token:${tokenId}`
  }
}

const ws = new Ws()
export default ws
