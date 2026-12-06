import { reactive } from 'vue'

// Connection state shown in the layout banner:
// - online: the browser has network access (navigator.onLine);
// - serverReachable: the realtime socket is connected. Starts as true so the
//   banner does not flash before the first connection attempt.
export const network = reactive({
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  serverReachable: true
})

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    network.online = true
  })
  window.addEventListener('offline', () => {
    network.online = false
  })
}
