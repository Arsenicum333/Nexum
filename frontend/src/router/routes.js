import { LAST_ROUTE_KEY } from '@/services/session'

const routes = [
  {
    path: '/',
    component: () => import('@/layouts/MainLayout.vue'),
    children: [
      {
        path: '',
        redirect: () => {
          if (typeof window === 'undefined') return '/chat/general'
          const lastRoute = localStorage.getItem(LAST_ROUTE_KEY)
          const isValidRoute =
            lastRoute === '/account/edit' ||
            lastRoute === '/welcome' ||
            /^\/workspace\/\d+\/chat\/[a-z0-9-]+$/.test(lastRoute || '') ||
            /^\/chat\/[a-z0-9-]+$/.test(lastRoute || '')
          return isValidRoute ? lastRoute : '/chat/general'
        }
      },
      {
        path: 'welcome',
        component: () => import('@/pages/NoWorkspacePage.vue')
      },
      {
        path: 'workspace/:workspaceId/chat/:channelName',
        component: () => import('@/pages/ChatPage.vue')
      },
      {
        path: 'workspace/:workspaceId',
        component: () => import('@/pages/ChatPage.vue')
      },
      {
        path: 'chat/:channelName',
        component: () => import('@/pages/ChatPage.vue')
      },
      {
        path: 'account/edit',
        component: () => import('@/pages/AccountSettingsPage.vue')
      }
    ]
  },

  {
    path: '/auth',
    component: () => import('@/layouts/AuthLayout.vue'),
    children: [
      { path: 'login', component: () => import('@/pages/LoginPage.vue') },
      { path: 'register', component: () => import('@/pages/RegisterPage.vue') }
    ]
  },
  // Always leave this as last one,
  // but you can also remove it
  {
    path: '/:catchAll(.*)*',
    component: () => import('@/pages/ErrorNotFound.vue')
  }
]

export default routes
