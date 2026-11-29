import { chatStore } from '@/store/chatStore'
import { notificationStore } from '@/store/notificationStore'
import { userStore } from '@/store/userStore'
import { socketService } from '@/services/socket'

export const LAST_ROUTE_KEY = 'nexum:last-route'

export function resetSession() {
  socketService.disconnect()
  chatStore.reset()
  notificationStore.clear()
  userStore.clear()
  if (typeof window !== 'undefined') localStorage.removeItem(LAST_ROUTE_KEY)
}
