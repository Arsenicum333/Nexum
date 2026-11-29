const ICON = '/nexumLogoOrange.svg'

function isSupported() {
  return typeof window !== 'undefined' && 'Notification' in window
}

export const notifier = {
  get permission() {
    return isSupported() ? Notification.permission : 'unsupported'
  },

  async requestPermission() {
    if (this.permission !== 'default') return this.permission
    return Notification.requestPermission()
  },

  show({ title, body, tag, onClick }) {
    if (this.permission !== 'granted') return false
    const notification = new Notification(title, { body, tag, icon: ICON })
    notification.onclick = () => {
      window.focus()
      notification.close()
      onClick?.()
    }
    return true
  }
}
