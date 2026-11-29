import { reactive } from 'vue'

export const userStore = reactive({
  id: '',
  firstName: '',
  lastName: '',
  email: '',
  username: '',
  displayName: '',
  status: 'offline',
  notificationMode: 'all',
  authenticated:
    typeof window !== 'undefined' &&
    Boolean(localStorage.getItem('nexum:access-token')),

  get shownName() {
    return this.displayName.trim() || this.username
  },

  update(data) {
    Object.assign(this, data)
    if (data.status) this.status = data.status.toLowerCase()
  },

  setAuthenticated(value) {
    this.authenticated = value
    if (typeof window === 'undefined') return

    if (!value) localStorage.removeItem('nexum:access-token')
  },

  clear() {
    this.id = ''
    this.firstName = ''
    this.lastName = ''
    this.email = ''
    this.username = ''
    this.displayName = ''
    this.status = 'offline'
    this.notificationMode = 'all'
    this.authenticated = false
  }
})
