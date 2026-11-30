import app from '@adonisjs/core/services/app'
import server from '@adonisjs/core/services/server'
import presence from '#services/presence'
import ws from '#services/ws'
import typing from '#services/typing'

app.ready(async () => {
  const httpServer = server.getNodeServer()
  if (!httpServer) return

  await presence.resetVisibleStatuses()
  ws.boot(httpServer, presence, typing)
})
