<template>
  <q-layout view="hHh lpR fFf">
    <q-header elevated>
      <q-toolbar class="relative-position">
        <q-btn
          flat
          dense
          round
          icon="arrow_back"
          aria-label="Go back"
          @click="goBack"
        >
          <q-tooltip>Go back</q-tooltip>
        </q-btn>
        <q-space />

        <q-toolbar-title shrink class="text-weight-bold">Nexum</q-toolbar-title>
      </q-toolbar>
      <div
        v-if="connectionMessage"
        class="bg-negative text-white text-caption text-center q-py-xs q-px-md"
        role="status"
      >
        <q-icon name="cloud_off" size="1rem" class="q-mr-xs" />
        {{ connectionMessage }}
      </div>
    </q-header>

    <q-drawer
      :model-value="workspaceRailVisible"
      @update:model-value="workspaceRailVisible = $event"
      show-if-above
      bordered
      :width="workspaceRailWidth"
      :breakpoint="0"
    >
      <div class="column full-height">
        <q-list class="col scroll">
          <q-item
            v-for="workspace in workspaces"
            :key="workspace.id"
            clickable
            v-ripple
            class="rounded-borders q-mb-xs flex flex-center q-px-none"
            :active="workspace.id === chatStore.activeWorkspaceId"
            @click="selectWorkspace(workspace)"
          >
            <q-avatar
              :color="
                workspace.id === chatStore.activeWorkspaceId
                  ? 'primary'
                  : 'grey-3'
              "
              :text-color="
                workspace.id === chatStore.activeWorkspaceId
                  ? 'white'
                  : 'primary'
              "
              square
              class="rounded-borders text-weight-bold"
            >
              {{ workspace.name[0].toUpperCase() }}
              <q-badge
                v-if="chatStore.workspaceBadge(workspace)"
                floating
                rounded
                :color="chatStore.workspaceBadge(workspace).color"
                :label="chatStore.workspaceBadge(workspace).label"
                :aria-label="
                  workspace.invitationCount
                    ? 'Pending channel invitation'
                    : `${workspace.unreadCount} unread messages`
                "
              />
            </q-avatar>

            <q-tooltip
              anchor="center right"
              self="center left"
              :offset="[10, 0]"
            >
              <div class="text-subtitle1 text-weight-bold">{{
                workspace.name
              }}</div>
              <div class="text-caption">Workspace</div>
            </q-tooltip>
          </q-item>

          <q-item
            clickable
            v-ripple
            aria-label="Create workspace"
            class="rounded-borders q-mb-xs flex flex-center q-px-none"
            @click="openCreateWorkspaceDialog"
          >
            <q-avatar
              color="grey-3"
              text-color="primary"
              square
              class="rounded-borders"
            >
              <q-icon name="add" />
            </q-avatar>

            <q-tooltip
              anchor="center right"
              self="center left"
              :offset="[10, 0]"
            >
              Create workspace
            </q-tooltip>
          </q-item>
        </q-list>
      </div>
    </q-drawer>

    <q-page-container>
      <router-view />
    </q-page-container>

    <q-footer bordered class="bg-white text-dark q-pa-none">
      <CommandBar />
    </q-footer>

    <q-dialog v-model="createWorkspaceDialog">
      <q-card class="workspace-dialog">
        <q-card-section class="row items-center justify-between">
          <div class="text-h6">Create workspace</div>
          <q-btn v-close-popup flat round dense icon="close" />
        </q-card-section>

        <q-form class="q-gutter-md" @submit="createWorkspace">
          <q-card-section>
            <q-input
              v-model="newWorkspaceName"
              outlined
              autofocus
              label="Workspace name"
              hint="Up to 40 characters"
              :rules="[workspaceNameRule]"
            />
          </q-card-section>

          <q-card-actions align="right" class="q-px-md q-pb-md">
            <q-btn v-close-popup flat no-caps label="Cancel" />
            <q-btn
              color="primary"
              no-caps
              label="Create workspace"
              type="submit"
            />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>
  </q-layout>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute, useRouter } from 'vue-router'
import CommandBar from '@/components/CommandBar.vue'
import { chatStore } from '@/store/chatStore'
import { userStore } from '@/store/userStore'
import { notificationStore } from '@/store/notificationStore'
import { authApi } from '@/services/authApi'
import { notifier } from '@/services/notifier'
import { socketService } from '@/services/socket'
import { network } from '@/services/network'
import { resetSession } from '@/services/session'

const router = useRouter()
const $q = useQuasar()
const route = useRoute()
const createWorkspaceDialog = ref(false)
const newWorkspaceName = ref('')
const workspaces = computed(() => chatStore.workspaces)
const connectionMessage = computed(() => {
  if (!network.online) return 'No internet connection'
  if (!network.serverReachable)
    return 'Lost connection to the server. Reconnecting...'
  return ''
})
const workspaceRailWidth = computed(() => ($q.screen.lt.md ? 56 : 80))
const workspaceRailVisible = computed({
  get() {
    if (!$q.screen.lt.md) return true
    if (route.path.startsWith('/account/edit')) return false
    return chatStore.workspaceRailVisible
  },
  set(value) {
    chatStore.workspaceRailVisible = value
  }
})

function workspaceNameRule(value) {
  const name = (value || '').trim()
  if (!name) return 'Enter a workspace name'
  if (name.length > 40) return 'Use up to 40 characters'
  if (
    workspaces.value.some(
      item => item.name.toLowerCase() === name.toLowerCase()
    )
  ) {
    return 'This workspace already exists'
  }
  return true
}

function openCreateWorkspaceDialog() {
  newWorkspaceName.value = ''
  createWorkspaceDialog.value = true
}

async function createWorkspace() {
  const name = newWorkspaceName.value.trim()
  if (workspaceNameRule(name) !== true) return
  try {
    await chatStore.createWorkspace(name)
    createWorkspaceDialog.value = false
    await router.push(chatStore.workspacePath())
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function selectWorkspace(workspace) {
  try {
    await chatStore.selectWorkspace(workspace.id)
    await router.push(chatStore.workspacePath())
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function reloadActiveChannel() {
  if (userStore.status === 'offline') return
  chatStore.channelsRevision++
  refreshWorkspaces()
  if (!chatStore.activeChannel) return
  try {
    await Promise.all([
      chatStore.loadMessages(chatStore.activeChannel),
      chatStore.loadMembers(chatStore.activeChannel)
    ])
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function refreshWorkspaces() {
  try {
    const previousIds = new Set(chatStore.workspaces.map(item => item.id))
    const previousActive = chatStore.activeWorkspaceId
    await chatStore.loadWorkspaces()
    const currentIds = new Set(chatStore.workspaces.map(item => item.id))

    const added = chatStore.workspaces.filter(item => !previousIds.has(item.id))
    if (added.length) {
      $q.notify({
        type: 'positive',
        message: `You were added to ${added.map(item => item.name).join(', ')}`
      })
      if (route.path === '/welcome') {
        await router.push(chatStore.workspacePath())
      }
    }

    if (previousActive && !currentIds.has(previousActive)) {
      $q.notify({
        type: 'warning',
        message: 'You no longer have access to that workspace'
      })
      await chatStore.forgetWorkspace(previousActive, { wasActive: true })
      await router.push(chatStore.workspacePath())
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function loadNotificationFeed() {
  if (userStore.status === 'offline' || userStore.status === 'dnd') return
  try {
    await notificationStore.load()
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function endSession() {
  try {
    await authApi.profile()
    // The session is still valid (e.g. the server restarted): reconnect
    socketService.reconnect()
  } catch (error) {
    if (error.status !== 401) return
    resetSession()
    $q.notify({ type: 'warning', message: 'Your session has ended' })
    await router.push('/auth/login')
  }
}

// The chat page of this channel is open in a visible tab. Other pages (e.g.
// account settings) keep a channel active without showing it.
function isOnScreen(channelId) {
  return (
    $q.appVisible &&
    route.path.includes('/chat/') &&
    String(channelId) === chatStore.activeChannel
  )
}

function notifyAboutMessage(payload) {
  const notification = notificationStore.fromMessage(payload)
  if (!notification) return

  const appVisible = $q.appVisible
  if (isOnScreen(notification.channelId) || userStore.status === 'dnd') return

  notificationStore.add(notification)
  if (appVisible) return

  notifier.show({
    title: notification.title,
    body: notification.text,
    tag: `channel-${notification.channelId}`,
    onClick: () => {
      notificationStore.markChannelRead(notification.channelId)
      router.push(notification.to)
    }
  })
}

async function loadNotificationSettings() {
  try {
    const { mode } = await authApi.notificationSettings()
    userStore.notificationMode = mode
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

function requestNotificationPermission() {
  window.removeEventListener('pointerdown', requestNotificationPermission)
  window.removeEventListener('keydown', requestNotificationPermission)
  notifier.requestPermission().catch(() => {})
}

async function connectSocket() {
  try {
    if (!userStore.id) userStore.update(await authApi.profile())
    socketService.connect({
      events: {
        'message:new': payload => {
          if (userStore.status === 'offline') return
          chatStore.receiveMessage(payload, {
            onScreen: isOnScreen(payload.channelId)
          })
          notifyAboutMessage(payload)
        },
        'channels:changed': () => {
          if (userStore.status === 'offline') return
          chatStore.channelsRevision++
          chatStore.refreshWorkspaceCounts().catch(() => {})
        },
        'invitation:new': ({ channelName, workspaceName, inviter }) => {
          $q.notify({
            type: 'info',
            icon: 'mail',
            message: `@${inviter} invited you to #${channelName}${
              workspaceName ? ` in ${workspaceName}` : ''
            }`
          })
        },
        'workspaces:changed': refreshWorkspaces,
        'workspace-members:changed': ({ workspaceId }) => {
          chatStore.refreshWorkspaceMembers(workspaceId).catch(() => {})
        },
        'members:changed': ({ channelId }) => {
          chatStore.refreshMembers(String(channelId)).catch(() => {})
        },
        'channel:read': ({ channelId, lastReadMessageId, unreadCount }) => {
          chatStore.setUnread(String(channelId), unreadCount)
          notificationStore.markReadUpTo(channelId, lastReadMessageId)
          // Read in another workspace (another tab): its rail badge changed
          const inOpenWorkspace = chatStore.textChannels.some(
            channel => channel.id === String(channelId)
          )
          if (!inOpenWorkspace)
            chatStore.refreshWorkspaceCounts().catch(() => {})
        },
        'channels:read-all': () => {
          chatStore.clearAllUnread()
          chatStore.clearWorkspaceCounts()
          notificationStore.markAllRead()
        },
        'user:updated': payload => {
          chatStore.updateUser(payload)
          if (String(payload.userId) === String(userStore.id)) {
            userStore.update({
              username: payload.username,
              displayName: payload.displayName
            })
          }
        },
        typing: payload => chatStore.receiveTyping(payload),
        'status:changed': ({ userId, status }) => {
          chatStore.updateMemberStatus(userId, status)
          if (String(userId) === String(userStore.id)) {
            userStore.status = status.toLowerCase()
          }
        }
      },
      onReconnect: () => {
        chatStore.resetTyping()
        reloadActiveChannel()
        loadNotificationFeed()
      },
      onServerDisconnect: endSession
    })
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

watch(
  () => userStore.status,
  (status, previous) => {
    if (status === 'offline') return
    if (previous === 'dnd') loadNotificationFeed()
    if (previous !== 'offline') return
    // Back online: channel list (with unread counts from the server), the
    // open channel and the notification list catch up on what was missed
    reloadActiveChannel()
    loadNotificationFeed()
  }
)

const MARK_READ_DELAY_MS = 500
let markReadTimer = null

const activeLastMessageId = computed(() => {
  const messages = chatStore.channelMessages[chatStore.activeChannel] || []
  return messages[messages.length - 1]?.id
})

// Whatever is on screen in a visible tab counts as read
watch(
  () => [
    chatStore.activeChannel,
    $q.appVisible,
    activeLastMessageId.value,
    route.path
  ],
  ([channelId]) => {
    clearTimeout(markReadTimer)
    if (!channelId || !isOnScreen(channelId) || !userStore.authenticated) {
      return
    }
    notificationStore.markChannelRead(channelId)
    markReadTimer = setTimeout(() => {
      chatStore.markChannelRead(channelId).catch(() => {})
    }, MARK_READ_DELAY_MS)
  },
  { immediate: true }
)

onMounted(() => {
  connectSocket()
  loadNotificationSettings()
  loadNotificationFeed()
  window.addEventListener('pointerdown', requestNotificationPermission)
  window.addEventListener('keydown', requestNotificationPermission)
})

onUnmounted(() => {
  clearTimeout(markReadTimer)
  socketService.disconnect()
  chatStore.resetTyping()
  notificationStore.clear()
  window.removeEventListener('pointerdown', requestNotificationPermission)
  window.removeEventListener('keydown', requestNotificationPermission)
})

function goBack() {
  const previousRoute = window.history.state?.back

  if (previousRoute && !previousRoute.startsWith('/auth/')) {
    router.back()
    return
  }

  router.push(chatStore.workspacePath())
}
</script>

<style scoped>
.workspace-dialog {
  width: 26.25rem;
  max-width: calc(100vw - 1.5rem);
}

@media (max-width: 600px) {
  .workspace-dialog :deep(.q-card__section),
  .workspace-dialog :deep(.q-card__actions) {
    padding: 0.75rem;
  }
}
</style>
