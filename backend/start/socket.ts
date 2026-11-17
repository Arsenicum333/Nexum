import app from '@adonisjs/core/services/app'
import server from '@adonisjs/core/services/server'
import ws from '#services/ws'

app.ready(() => {
  const httpServer = server.getNodeServer()
  if (httpServer) ws.boot(httpServer)
})
