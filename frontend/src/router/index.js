import { defineRouter } from '#q-app'
import {
  createMemoryHistory,
  createRouter,
  createWebHashHistory,
  createWebHistory
} from 'vue-router'

import routes from './routes.js'
import { authApi } from '@/services/authApi'
import { userStore } from '@/store/userStore'
import { chatStore } from '@/store/chatStore'
import { LAST_ROUTE_KEY, resetSession } from '@/services/session'

/*
 * If not building with SSR mode, you can
 * directly export the Router instantiation;
 *
 * The function below can be async too; either use
 * async/await or return a Promise which resolves
 * with the Router instance.
 */

export default defineRouter((/* { store, ssrContext } */) => {
  const createHistory = import.meta.env.QUASAR_SERVER
    ? createMemoryHistory
    : import.meta.env.QUASAR_VUE_ROUTER_MODE === 'history'
      ? createWebHistory
      : createWebHashHistory

  const Router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes,

    // Leave this as is and make changes in quasar.conf.js instead!
    // quasar.conf.js -> build -> vueRouterMode
    // quasar.conf.js -> build -> publicPath
    history: createHistory(import.meta.env.QUASAR_VUE_ROUTER_BASE)
  })

  Router.beforeEach(async to => {
    const isAuthRoute = to.path.startsWith('/auth/')

    if (!authApi.hasSession()) {
      resetSession()
      return isAuthRoute
        ? true
        : { path: '/auth/login', query: { redirect: to.fullPath } }
    }

    if (!userStore.authenticated) {
      try {
        userStore.update(await authApi.profile())
        userStore.setAuthenticated(true)
      } catch (error) {
        resetSession()
        if (error.status === 401) userStore.setAuthenticated(false)
        return isAuthRoute
          ? true
          : { path: '/auth/login', query: { redirect: to.fullPath } }
      }
    }

    if (!chatStore.workspaces.length) await chatStore.loadWorkspaces()
    if (!chatStore.workspaces.length) {
      const isEmptyStateRoute =
        to.path === '/welcome' || to.path === '/account/edit'
      return isEmptyStateRoute ? true : { path: '/welcome' }
    }
    if (isAuthRoute || to.path === '/welcome') {
      return { path: chatStore.workspacePath() }
    }
    const workspaceId = to.params.workspaceId
    if (workspaceId && String(workspaceId) !== chatStore.activeWorkspaceId) {
      await chatStore.selectWorkspace(String(workspaceId))
      if (String(workspaceId) !== chatStore.activeWorkspaceId) {
        return { path: chatStore.workspacePath(String(to.params.channelName)) }
      }
    }
    if (!workspaceId && to.params.channelName) {
      return { path: chatStore.workspacePath(String(to.params.channelName)) }
    }

    if (to.params.channelName) {
      const findRequestedChannel = () =>
        chatStore.textChannels.find(
          channel => channel.name === to.params.channelName
        )
      let requestedChannel = findRequestedChannel()
      if (!requestedChannel || requestedChannel.invited) {
        await chatStore.loadChannels()
        requestedChannel = findRequestedChannel()
      }
      if (requestedChannel && !requestedChannel.invited) {
        chatStore.setActiveChannel(requestedChannel.id)
      } else {
        return { path: chatStore.workspacePath() }
      }
    }

    return true
  })

  Router.afterEach(to => {
    if (
      typeof window !== 'undefined' &&
      !to.path.startsWith('/auth/') &&
      to.path !== '/'
    ) {
      localStorage.setItem(LAST_ROUTE_KEY, to.fullPath)
    }
  })

  return Router
})
