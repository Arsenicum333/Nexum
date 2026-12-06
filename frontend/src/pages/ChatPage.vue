<template>
  <q-page class="flex row no-wrap fit">
    <div
      class="channels-sidebar bg-grey-2 column"
      :class="{ 'mobile-pane-hidden': isMobile && !showChannels }"
    >
      <div
        class="q-pa-md text-weight-bold text-subtitle1 row items-center justify-between border-bottom"
      >
        <span class="ellipsis">{{ currentWorkspaceName }}</span>
        <div class="row items-center no-wrap">
          <q-btn
            v-if="chatStore.activeWorkspaceId"
            flat
            round
            dense
            icon="expand_more"
            size="sm"
            color="grey-7"
            aria-label="Workspace options"
          >
            <q-tooltip>Workspace options</q-tooltip>
            <q-menu anchor="bottom right" self="top right">
              <q-list dense style="min-width: 12.5rem">
                <q-item
                  clickable
                  v-close-popup
                  @click="openAddWorkspaceMemberDialog"
                >
                  <q-item-section avatar
                    ><q-icon name="person_add"
                  /></q-item-section>
                  <q-item-section>Add people</q-item-section>
                </q-item>
                <q-item
                  clickable
                  v-close-popup
                  @click="openWorkspaceMembersDialog"
                >
                  <q-item-section avatar
                    ><q-icon name="group"
                  /></q-item-section>
                  <q-item-section>Members</q-item-section>
                </q-item>
                <q-separator />
                <q-item
                  v-if="chatStore.isWorkspaceOwner"
                  clickable
                  v-close-popup
                  @click="confirmDeleteWorkspace"
                >
                  <q-item-section avatar>
                    <q-icon name="delete" color="negative" />
                  </q-item-section>
                  <q-item-section class="text-negative"
                    >Delete workspace</q-item-section
                  >
                </q-item>
                <q-item
                  v-else
                  clickable
                  v-close-popup
                  @click="confirmLeaveWorkspace"
                >
                  <q-item-section avatar>
                    <q-icon name="logout" color="negative" />
                  </q-item-section>
                  <q-item-section class="text-negative"
                    >Leave workspace</q-item-section
                  >
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
          <q-btn
            v-if="isMobile"
            flat
            round
            dense
            icon="chat"
            size="sm"
            aria-label="Open chat"
            @click="showChannels = false"
          />
        </div>
      </div>

      <q-scroll-area class="col">
        <q-list padding dense class="text-grey-8">
          <div class="row items-center justify-between q-px-sm q-pb-xs">
            <span
              class="text-uppercase text-weight-bolder text-caption text-grey-7"
            >
              Text Channels
            </span>
            <q-btn
              flat
              round
              dense
              icon="add"
              size="xs"
              color="grey-7"
              @click="openCreateChannelDialog"
            >
              <q-tooltip>Create Channel</q-tooltip>
            </q-btn>
          </div>

          <q-item
            v-for="channel in sortedChannels"
            :key="channel.id"
            clickable
            v-ripple
            :active="chatStore.activeChannel === channel.id"
            :active-class="
              channel.invited
                ? 'bg-orange text-white text-weight-bold'
                : 'bg-grey-4 text-primary text-weight-bold'
            "
            class="rounded-borders q-mx-xs q-mb-xs"
            :class="{ 'bg-orange text-white': channel.invited }"
            :style="
              channel.invited
                ? 'box-shadow: 0 0 10px rgba(255, 152, 0, 0.6)'
                : ''
            "
            @click="openChannel(channel)"
          >
            <q-item-section avatar class="min-width-auto q-pr-sm">
              <q-icon :name="channel.private ? 'lock' : 'tag'" size="xs" />
            </q-item-section>
            <q-item-section class="ellipsis">{{ channel.name }}</q-item-section>
            <q-item-section side v-if="channel.invited">
              <div class="row items-center no-wrap">
                <q-badge
                  rounded
                  color="orange-10"
                  text-color="white"
                  label="!"
                  class="text-weight-bold q-mr-xs"
                  style="padding: 0.25rem 0.5rem"
                />
                <q-btn
                  flat
                  round
                  dense
                  size="sm"
                  icon="close"
                  aria-label="Decline invitation"
                  @click.stop="declineInvitation(channel)"
                />
              </div>
            </q-item-section>
            <q-item-section side v-else-if="chatStore.unreadCounts[channel.id]">
              <q-badge
                rounded
                color="primary"
                :label="chatStore.unreadCounts[channel.id]"
              />
            </q-item-section>
          </q-item>
        </q-list>
      </q-scroll-area>
    </div>

    <div
      class="chat-pane col column bg-white"
      :class="{ 'mobile-pane-hidden': isMobile && showChannels }"
    >
      <div
        class="q-px-md q-py-sm border-bottom row items-center justify-between"
      >
        <div class="row items-center">
          <q-btn
            v-if="isMobile"
            flat
            round
            dense
            icon="arrow_back"
            aria-label="Open channels"
            class="q-mr-sm"
            @click="showChannels = true"
          />
          <q-icon
            :name="currentChannel?.private ? 'lock' : 'tag'"
            size="sm"
            class="q-mr-xs text-grey-7"
          />
          <span class="text-weight-bold text-subtitle1">{{
            currentChannel ? currentChannelName : 'No channel selected'
          }}</span>
        </div>
        <div>
          <NotificationsMenu />
          <q-btn
            flat
            round
            dense
            icon="people"
            color="grey-7"
            @click="openMembersDialog"
          >
            <q-tooltip>View members</q-tooltip>
          </q-btn>
          <q-btn flat round dense icon="more_vert" color="grey-7">
            <q-tooltip>Channel options</q-tooltip>
            <q-menu anchor="bottom right" self="top right">
              <q-list dense style="min-width: 11.25rem">
                <q-item
                  clickable
                  v-close-popup
                  :disable="
                    !currentChannel ||
                    currentChannel.invited ||
                    currentChannel.isOwner
                  "
                  @click="leaveChannel"
                >
                  <q-item-section avatar
                    ><q-icon name="logout"
                  /></q-item-section>
                  <q-item-section>{{
                    currentChannel?.isOwner
                      ? 'Close channel with /quit'
                      : 'Leave channel'
                  }}</q-item-section>
                </q-item>
                <q-separator />
                <q-item
                  clickable
                  v-close-popup
                  :disable="!currentChannel || !currentChannel.isOwner"
                  @click="deleteChannel"
                >
                  <q-item-section avatar
                    ><q-icon name="delete" color="negative"
                  /></q-item-section>
                  <q-item-section class="text-negative"
                    >Delete channel</q-item-section
                  >
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
        </div>
      </div>

      <q-scroll-area ref="scrollArea" class="col q-pa-md" @scroll="onScroll">
        <div
          v-if="!currentChannel"
          class="full-height flex flex-center column text-grey-7"
        >
          <div class="q-mb-md">You are not a member of any channels yet.</div>
          <q-btn
            color="primary"
            icon="add"
            label="Create a channel"
            @click="openCreateChannelDialog"
          />
        </div>
        <div
          v-else
          class="row justify-center items-center text-caption text-grey-6"
          style="min-height: 2rem"
        >
          <q-spinner-dots
            v-if="loadingMore || (loadingInitial && !currentMessages.length)"
            size="1.5rem"
            color="primary"
          />
          <span v-else-if="!messagesLoaded && userStore.status === 'offline'"
            >You are offline. Messages will load when you switch to online</span
          >
          <span v-else-if="messagesLoaded && !hasMore"
            >Beginning of #{{ currentChannelName }}</span
          >
        </div>

        <template v-if="currentChannel">
          <template
            v-for="{ message: msg, separator } in messageItems"
            :key="msg.id"
          >
            <div
              v-if="separator"
              class="row items-center no-wrap q-my-md text-caption text-grey-6"
            >
              <q-separator class="col" />
              <span class="q-px-md text-weight-medium">{{ separator }}</span>
              <q-separator class="col" />
            </div>
            <div
              class="q-mb-md q-pa-xs rounded-borders"
              :class="{ 'bg-orange-1': isMentioned(msg) }"
              :style="{
                borderLeft: isMentioned(msg)
                  ? '3px solid #ff9800'
                  : '3px solid transparent'
              }"
            >
              <div class="row items-center q-mb-xs">
                <q-avatar
                  size="1.75rem"
                  color="amber-8"
                  text-color="white"
                  class="q-mr-sm"
                >
                  {{ authorName(msg)[0] }}
                </q-avatar>
                <span class="text-weight-bold q-mr-sm">{{
                  authorName(msg)
                }}</span>
                <span class="text-caption text-grey-6">{{ msg.time }}</span>
              </div>
              <div class="q-pl-xl text-body2 text-grey-9">
                <template
                  v-for="(part, index) in messageParts(msg)"
                  :key="index"
                >
                  <span
                    v-if="part.mention"
                    class="q-px-xs rounded-borders text-weight-bold"
                    :class="
                      part.me
                        ? 'bg-orange-3 text-orange-10'
                        : 'bg-blue-1 text-primary'
                    "
                    >{{ part.text }}</span
                  >
                  <span v-else>{{ part.text }}</span>
                </template>
              </div>
            </div>
          </template>
        </template>
      </q-scroll-area>

      <div
        v-if="previewedTyper"
        class="draft-preview q-mx-md q-mb-xs q-pa-sm rounded-borders bg-grey-1"
      >
        <div class="row items-center justify-between q-mb-xs">
          <span class="text-caption text-grey-7">
            <b>{{ previewedTyper.name }}</b> is writing
          </span>
          <q-btn
            flat
            round
            dense
            size="xs"
            icon="close"
            aria-label="Close draft preview"
            @click="previewUserId = ''"
          />
        </div>
        <div class="draft-text text-body2 text-grey-9">{{
          previewedTyper.text
        }}</div>
      </div>

      <div
        v-if="typingUsers.length"
        class="q-px-md q-py-xs text-caption text-grey-7"
      >
        <span class="row items-center no-wrap">
          <q-spinner-dots size="1.25rem" color="grey-7" class="q-mr-xs" />
          <span class="ellipsis">
            <template v-for="(typer, index) in typingUsers" :key="typer.userId">
              <span v-if="index">{{
                index === typingUsers.length - 1 ? ' and ' : ', '
              }}</span>
              <a
                href="#"
                class="typing-name text-weight-bold"
                :class="{ 'text-primary': typer.userId === previewUserId }"
                :title="`See what @${typer.username} is writing`"
                @click.prevent="toggleDraftPreview(typer.userId)"
                >{{ typer.name }}</a
              >
            </template>
            {{ typingUsers.length === 1 ? 'is' : 'are' }} typing...
          </span>
        </span>
      </div>
    </div>

    <q-dialog v-model="createChannelDialog">
      <q-card class="chat-dialog create-channel-dialog">
        <q-card-section class="row items-center justify-between">
          <div class="text-h6">Create channel</div>
          <q-btn v-close-popup flat round dense icon="close" />
        </q-card-section>
        <q-form class="q-gutter-md" @submit="createChannel">
          <q-card-section>
            <q-input
              v-model="newChannelName"
              outlined
              autofocus
              label="Channel name"
              hint="Use lowercase letters, numbers or hyphens"
              :rules="[channelNameRule]"
            />
            <q-option-group
              v-model="newChannelType"
              class="q-mt-md"
              type="radio"
              :options="channelTypeOptions"
            />
          </q-card-section>
          <q-card-actions align="right" class="q-px-md q-pb-md">
            <q-btn v-close-popup flat label="Cancel" />
            <q-btn color="primary" label="Create channel" type="submit" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>

    <q-dialog v-model="workspaceMembersDialog">
      <q-card class="chat-dialog members-dialog">
        <q-card-section class="row items-center justify-between">
          <div>
            <div class="text-h6">Workspace members</div>
            <div class="text-caption text-grey-6">
              {{ workspaceMembers.length }} members in
              {{ currentWorkspaceName }}
            </div>
          </div>
          <q-btn v-close-popup flat round dense icon="close" />
        </q-card-section>
        <q-list separator>
          <q-item v-for="member in workspaceMembers" :key="member.id">
            <q-item-section avatar>
              <q-avatar :color="statusColor(member.status)" text-color="white">
                {{ member.name[0]?.toUpperCase() }}
              </q-avatar>
            </q-item-section>
            <q-item-section>
              <q-item-label>{{ member.name }}</q-item-label>
              <q-item-label caption>@{{ member.username }}</q-item-label>
            </q-item-section>
            <q-item-section side>
              <div class="row items-center no-wrap q-gutter-xs">
                <q-badge
                  v-if="member.role === 'OWNER'"
                  color="primary"
                  label="owner"
                />
                <span v-else class="text-caption text-grey-6">{{
                  member.status
                }}</span>
                <q-btn
                  v-if="chatStore.isWorkspaceOwner && member.role !== 'OWNER'"
                  flat
                  round
                  dense
                  size="sm"
                  icon="person_remove"
                  color="negative"
                  :aria-label="`Remove @${member.username}`"
                  @click="confirmRemoveWorkspaceMember(member)"
                >
                  <q-tooltip>Remove from workspace</q-tooltip>
                </q-btn>
              </div>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>

    <q-dialog v-model="addWorkspaceMemberDialog">
      <q-card class="chat-dialog">
        <q-card-section class="row items-center justify-between">
          <div>
            <div class="text-h6">Add people</div>
            <div class="text-caption text-grey-6">
              to {{ currentWorkspaceName }}
            </div>
          </div>
          <q-btn v-close-popup flat round dense icon="close" />
        </q-card-section>
        <q-form @submit="addWorkspaceMember">
          <q-card-section>
            <q-input
              v-model="workspaceMemberUsername"
              outlined
              autofocus
              label="Nickname"
              prefix="@"
              hint="They will see this workspace right away"
              :rules="[value => !!value?.trim() || 'Enter a nickname']"
            />
          </q-card-section>
          <q-card-actions align="right" class="q-px-md q-pb-md">
            <q-btn v-close-popup flat label="Cancel" />
            <q-btn
              color="primary"
              label="Add"
              type="submit"
              :loading="workspaceMemberSubmitting"
            />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>

    <q-dialog v-model="chatStore.membersDialogOpen">
      <q-card class="chat-dialog members-dialog">
        <q-card-section class="row items-center justify-between">
          <div>
            <div class="text-h6">Channel members</div>
            <div class="text-caption text-grey-6"
              >{{ members.length }} members in #{{ currentChannelName }}</div
            >
          </div>
          <q-btn v-close-popup flat round dense icon="close" />
        </q-card-section>
        <q-list separator>
          <q-item class="q-py-md">
            <q-item-section>
              <q-input
                v-model="inviteUsername"
                dense
                outlined
                label="Invite by username"
                @keyup.enter="inviteMember"
              />
            </q-item-section>
            <q-item-section side>
              <q-btn
                round
                flat
                dense
                icon="person_add"
                aria-label="Invite member"
                :loading="inviteSubmitting"
                :disable="!inviteUsername.trim() || !currentChannel"
                @click="inviteMember"
              />
            </q-item-section>
          </q-item>
          <q-item v-for="member in members" :key="member.id">
            <q-item-section avatar>
              <q-avatar :color="statusColor(member.status)" text-color="white">
                {{ member.name[0]?.toUpperCase() }}
              </q-avatar>
            </q-item-section>
            <q-item-section>
              <q-item-label>{{ member.name }}</q-item-label>
              <q-item-label caption>@{{ member.username }}</q-item-label>
            </q-item-section>
            <q-item-section side>
              <q-badge
                v-if="
                  member.role === 'OWNER' ||
                  member.id === currentChannel?.ownerId
                "
                color="primary"
                label="owner"
              />
              <span v-else class="text-caption text-grey-6">{{
                member.status
              }}</span>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute, useRouter } from 'vue-router'
import { userStore } from '@/store/userStore'
import { chatStore } from '@/store/chatStore'
import NotificationsMenu from '@/components/NotificationsMenu.vue'

const route = useRoute()
const router = useRouter()
const $q = useQuasar()
const createChannelDialog = ref(false)
const showChannels = ref(true)
const newChannelName = ref('')
const newChannelType = ref('public')
const inviteUsername = ref('')
const addWorkspaceMemberDialog = ref(false)
const workspaceMembersDialog = ref(false)
const workspaceMemberUsername = ref('')
const workspaceMemberSubmitting = ref(false)
const inviteSubmitting = ref(false)
const scrollArea = ref(null)
const loadingMore = ref(false)
const loadingInitial = ref(false)
const LOAD_MORE_THRESHOLD_PX = 150
const NEAR_BOTTOM_THRESHOLD_PX = 150
let isRefreshingChannels = false
let refreshQueued = false

const channelTypeOptions = [
  { label: 'Public channel - anyone can join', value: 'public' },
  { label: 'Private channel - invitation only', value: 'private' }
]

const isMobile = computed(() => $q.screen.lt.sm)

const currentChannel = computed(() =>
  chatStore.textChannels.find(channel => channel.id === chatStore.activeChannel)
)
const currentChannelName = computed(() => currentChannel.value?.name || '')
const currentWorkspaceName = computed(
  () =>
    chatStore.workspaces.find(
      workspace => workspace.id === chatStore.activeWorkspaceId
    )?.name || 'Nexum'
)
const previewUserId = ref('')
const typingUsers = computed(() =>
  chatStore.typingUsers(chatStore.activeChannel)
)
const previewedTyper = computed(() =>
  typingUsers.value.find(typer => typer.userId === previewUserId.value)
)
const members = computed(() => chatStore.getMembers(userStore))
const workspaceMembers = computed(
  () => chatStore.workspaceMembers[chatStore.activeWorkspaceId] || []
)
const sortedChannels = computed(() => chatStore.sortedChannels)
const lastMessage = computed(() => {
  const messages = chatStore.channelMessages[chatStore.activeChannel] || []
  return messages[messages.length - 1]
})

const currentMessages = computed(
  () => chatStore.channelMessages[chatStore.activeChannel] || []
)
function dayLabel(value) {
  const date = new Date(value)
  const today = new Date()
  const startOfDay = day =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate())
  const daysAgo = Math.round((startOfDay(today) - startOfDay(date)) / 86400000)
  if (daysAgo === 0) return 'Today'
  if (daysAgo === 1) return 'Yesterday'
  return date.toLocaleDateString([], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric'
  })
}

const messageItems = computed(() => {
  let previousDay = ''
  return currentMessages.value.map(message => {
    const day = new Date(message.createdAt).toDateString()
    const separator = day === previousDay ? '' : dayLabel(message.createdAt)
    previousDay = day
    return { message, separator }
  })
})
const messagesLoaded = computed(
  () => chatStore.channelHasMore[chatStore.activeChannel] !== undefined
)
const hasMore = computed(
  () => chatStore.channelHasMore[chatStore.activeChannel] === true
)

function syncChannelFromRoute(channelName) {
  const channel = chatStore.textChannels.find(item => item.name === channelName)
  if (channel) chatStore.setActiveChannel(channel.id)
}

function toggleDraftPreview(userId) {
  previewUserId.value = previewUserId.value === userId ? '' : userId
}

function selectChannel(channel) {
  chatStore.setActiveChannel(channel.id)
  router.push(chatStore.workspacePath(channel.name))
  if (isMobile.value) showChannels.value = false
}

async function openChannel(channel) {
  if (channel.invited) {
    await acceptInvitation(channel)
    return
  }
  selectChannel(channel)
}

function getScrollElement() {
  return scrollArea.value?.getScrollTarget()
}

async function scrollToBottom() {
  await nextTick()
  const element = getScrollElement()
  if (element) element.scrollTop = element.scrollHeight
}

async function loadMore() {
  const channelId = chatStore.activeChannel
  if (!channelId || loadingMore.value || loadingInitial.value || !hasMore.value)
    return

  loadingMore.value = true
  const element = getScrollElement()
  let distanceFromBottom = null
  try {
    const added = await chatStore.loadOlderMessages(channelId, {
      onBeforePrepend: () => {
        if (element)
          distanceFromBottom = element.scrollHeight - element.scrollTop
      }
    })
    if (channelId !== chatStore.activeChannel) return
    await nextTick()
    if (element && added && distanceFromBottom !== null) {
      element.scrollTop = element.scrollHeight - distanceFromBottom
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
    return
  } finally {
    loadingMore.value = false
  }
  fillViewport()
}

async function fillViewport() {
  await nextTick()
  const element = getScrollElement()
  if (element && hasMore.value && element.scrollTop < LOAD_MORE_THRESHOLD_PX) {
    void loadMore()
  }
}

function onScroll(info) {
  if (info.verticalPosition < LOAD_MORE_THRESHOLD_PX) void loadMore()
}

watch(
  () => route.params.channelName,
  channelName => syncChannelFromRoute(channelName),
  { immediate: true }
)
watch(
  () => chatStore.activeChannel,
  async channelId => {
    previewUserId.value = ''
    scrollToBottom()
    if (!channelId) {
      loadingInitial.value = false
      return
    }

    loadingInitial.value = true
    try {
      await Promise.all([
        chatStore.loadMessages(channelId),
        chatStore.loadMembers(channelId)
      ])
      if (channelId !== chatStore.activeChannel) return
      await scrollToBottom()
    } catch (error) {
      $q.notify({ type: 'negative', message: error.message })
      return
    } finally {
      if (channelId === chatStore.activeChannel) loadingInitial.value = false
    }
    fillViewport()
  },
  { immediate: true }
)
watch(
  () => lastMessage.value?.id,
  () => {
    const element = getScrollElement()
    const nearBottom =
      element &&
      element.scrollHeight - element.scrollTop - element.clientHeight <
        NEAR_BOTTOM_THRESHOLD_PX
    if (lastMessage.value?.author === 'me' || nearBottom) scrollToBottom()
  }
)
watch(
  () => chatStore.channelsRevision,
  () => void refreshChannels()
)
watch(
  isMobile,
  mobile => {
    if (!mobile) showChannels.value = true
  },
  { immediate: true }
)
watch(
  [isMobile, showChannels],
  ([mobile, channelsVisible]) => {
    chatStore.workspaceRailVisible = !mobile || channelsVisible
  },
  { immediate: true }
)

async function refreshChannels() {
  if (document.visibilityState === 'hidden' || !userStore.authenticated) return
  if (userStore.status === 'offline') return
  if (isRefreshingChannels) {
    refreshQueued = true
    return
  }
  isRefreshingChannels = true
  try {
    await chatStore.loadChannels()
    const activeChannel = chatStore.textChannels.find(
      channel => channel.id === chatStore.activeChannel
    )
    const channelName = activeChannel?.name || 'general'
    if (route.params.channelName !== channelName) {
      await router.replace(chatStore.workspacePath(channelName))
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  } finally {
    isRefreshingChannels = false
    if (refreshQueued) {
      refreshQueued = false
      void refreshChannels()
    }
  }
}

function refreshChannelsWhenVisible() {
  if (document.visibilityState === 'visible') void refreshChannels()
}

onMounted(async () => {
  window.addEventListener('focus', refreshChannelsWhenVisible)
  document.addEventListener('visibilitychange', refreshChannelsWhenVisible)

  isRefreshingChannels = true
  try {
    await chatStore.loadChannels()
    syncChannelFromRoute(route.params.channelName)
    const selectedChannel = chatStore.textChannels.find(
      channel => channel.id === chatStore.activeChannel
    )
    if (selectedChannel && route.params.channelName !== selectedChannel.name) {
      await router.replace(chatStore.workspacePath(selectedChannel.name))
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  } finally {
    isRefreshingChannels = false
  }
  scrollToBottom()
})

onUnmounted(() => {
  window.removeEventListener('focus', refreshChannelsWhenVisible)
  document.removeEventListener('visibilitychange', refreshChannelsWhenVisible)
})

function authorName(msg) {
  return msg.author === 'me' ? userStore.shownName : msg.author
}

// Mentions come from the server with the nickname as it was written, so they
// keep working after the mentioned user renames themselves
function messageParts(msg) {
  const mentions = new Map(
    (msg.mentions || []).map(mention => [mention.as, mention.userId])
  )
  return msg.text
    .split(/(@\w+)/g)
    .filter(Boolean)
    .map(part => {
      const mentionedId = part.startsWith('@')
        ? mentions.get(part.slice(1).toLowerCase())
        : undefined
      return {
        text: part,
        mention: Boolean(mentionedId),
        me: mentionedId === String(userStore.id)
      }
    })
}

function isMentioned(msg) {
  return (
    msg.author !== 'me' &&
    (msg.mentions || []).some(
      mention => mention.userId === String(userStore.id)
    )
  )
}

function statusColor(status) {
  if (status === 'online') return 'positive'
  if (status === 'dnd') return 'negative'
  return 'grey-6'
}

function channelNameRule(value) {
  const normalizedName = value.trim().toLowerCase()
  if (!normalizedName) return 'Enter a channel name'
  if (normalizedName.length > 40) return 'Use up to 40 characters'
  if (!/^[a-z0-9-]+$/.test(normalizedName))
    return 'Use lowercase letters, numbers or hyphens'
  if (chatStore.textChannels.some(channel => channel.name === normalizedName))
    return 'This channel already exists'
  return true
}

function openCreateChannelDialog() {
  newChannelName.value = ''
  newChannelType.value = 'public'
  createChannelDialog.value = true
}

async function createChannel() {
  const name = newChannelName.value.trim().toLowerCase()
  if (channelNameRule(name) !== true) return
  try {
    const channel = await chatStore.createChannel(
      name,
      newChannelType.value === 'private'
    )
    await router.push(chatStore.workspacePath(channel.name))
    createChannelDialog.value = false
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function leaveChannel() {
  try {
    const channel = await chatStore.leaveActiveChannel()
    await router.push(
      channel
        ? chatStore.workspacePath(channel.name)
        : chatStore.workspacePath()
    )
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function deleteChannel() {
  try {
    const channel = await chatStore.deleteActiveChannel()
    await router.push(
      channel
        ? chatStore.workspacePath(channel.name)
        : chatStore.workspacePath()
    )
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function acceptInvitation(channel) {
  try {
    const accepted = await chatStore.acceptInvitation(channel)
    if (accepted) {
      await router.push(chatStore.workspacePath(accepted.name))
      if (isMobile.value) showChannels.value = false
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function declineInvitation(channel) {
  try {
    await chatStore.declineInvitation(channel)
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

async function inviteMember() {
  const username = inviteUsername.value.trim()
  if (!username) return
  inviteSubmitting.value = true
  try {
    await chatStore.inviteMember(username)
    inviteUsername.value = ''
    $q.notify({ type: 'positive', message: `Invitation sent to @${username}` })
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  } finally {
    inviteSubmitting.value = false
  }
}

async function openWorkspaceMembersDialog() {
  try {
    await chatStore.loadWorkspaceMembers()
    workspaceMembersDialog.value = true
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}

function confirm(title, message, action) {
  $q.dialog({
    title,
    message,
    cancel: true,
    persistent: true,
    ok: { label: title, color: 'negative', flat: true }
  }).onOk(async () => {
    try {
      await action()
    } catch (error) {
      $q.notify({ type: 'negative', message: error.message })
    }
  })
}

function confirmRemoveWorkspaceMember(member) {
  confirm(
    'Remove member',
    `Remove @${member.username} from ${currentWorkspaceName.value}? Channels they created here will be closed.`,
    async () => {
      const result = await chatStore.removeWorkspaceMember(member.id)
      $q.notify({ type: 'positive', message: result.message })
    }
  )
}

function confirmLeaveWorkspace() {
  confirm(
    'Leave workspace',
    `Leave ${currentWorkspaceName.value}? Channels you created here will be closed.`,
    async () => {
      const result = await chatStore.leaveActiveWorkspace()
      $q.notify({ type: 'positive', message: result.message })
      await router.push(chatStore.workspacePath())
    }
  )
}

function confirmDeleteWorkspace() {
  confirm(
    'Delete workspace',
    `Delete ${currentWorkspaceName.value} with all its channels and messages? This cannot be undone.`,
    async () => {
      const result = await chatStore.deleteActiveWorkspace()
      $q.notify({ type: 'positive', message: result.message })
      await router.push(chatStore.workspacePath())
    }
  )
}

function openAddWorkspaceMemberDialog() {
  workspaceMemberUsername.value = ''
  addWorkspaceMemberDialog.value = true
}

async function addWorkspaceMember() {
  const username = workspaceMemberUsername.value.trim().replace(/^@/, '')
  if (!username || workspaceMemberSubmitting.value) return
  workspaceMemberSubmitting.value = true
  try {
    const result = await chatStore.addWorkspaceMember(username)
    addWorkspaceMemberDialog.value = false
    $q.notify({ type: 'positive', message: result.message })
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  } finally {
    workspaceMemberSubmitting.value = false
  }
}

async function openMembersDialog() {
  try {
    await chatStore.loadMembers()
    chatStore.openMembersDialog()
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
  }
}
</script>

<style scoped>
.channels-sidebar {
  width: 15rem;
  min-width: 15rem;
  border-right: 1px solid #e0e0e0;
}

.min-width-auto {
  min-width: auto;
}

.border-bottom {
  border-bottom: 1px solid #e0e0e0;
}

.border-top {
  border-top: 1px solid #e0e0e0;
}

.chat-dialog {
  width: 26.25rem;
  max-width: calc(100vw - 1.5rem);
}

.typing-name {
  color: inherit;
  text-decoration: underline dotted;
  cursor: pointer;
}

.draft-preview {
  border: 1px dashed #bdbdbd;
}

.draft-text {
  max-height: 6rem;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.members-dialog {
  width: 22.5rem;
}

@media (max-width: 600px) {
  .channels-sidebar {
    width: 100%;
    min-width: 0;
  }

  .mobile-pane-hidden {
    display: none !important;
  }

  .chat-pane :deep(.q-px-md) {
    padding-left: 0.625rem;
    padding-right: 0.625rem;
  }

  .chat-pane :deep(.q-pa-md) {
    padding: 0.625rem;
  }

  .chat-pane .text-subtitle1 {
    font-size: 0.95rem;
  }

  .channels-sidebar :deep(.q-pa-md) {
    padding: 0.625rem;
  }

  .channels-sidebar :deep(.q-list--padding) {
    padding: 0.5rem;
  }

  .chat-dialog :deep(.q-card__section),
  .chat-dialog :deep(.q-card__actions) {
    padding: 0.75rem;
  }
}
</style>
