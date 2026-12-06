<template>
  <div class="command-bar q-pr-md row items-center relative-position">
    <q-list class="account-slot">
      <UserMenu />
    </q-list>
    <q-separator vertical class="self-stretch" />
    <q-card v-if="mentionOptions.length" bordered class="mention-menu absolute">
      <q-list dense padding>
        <div
          class="q-px-md q-pb-xs text-uppercase text-weight-bolder text-caption text-grey-7"
        >
          Mention
        </div>
        <q-item
          v-for="member in mentionOptions"
          :key="member.id"
          clickable
          v-ripple
          class="rounded-borders q-mx-xs"
          @click="insertMention(member)"
        >
          <q-item-section avatar class="min-width-auto q-pr-sm">
            <q-avatar
              size="1.5rem"
              :color="member.status === 'online' ? 'positive' : 'grey-6'"
              text-color="white"
            >
              {{ member.name[0]?.toUpperCase() }}
            </q-avatar>
          </q-item-section>
          <q-item-section>{{ member.name }}</q-item-section>
          <q-item-section side>@{{ member.username }}</q-item-section>
        </q-item>
      </q-list>
    </q-card>
    <q-card v-if="commandOptions.length" bordered class="mention-menu absolute">
      <q-list dense padding>
        <div
          class="q-px-md q-pb-xs text-uppercase text-weight-bolder text-caption text-grey-7"
        >
          Commands
        </div>
        <q-item
          v-for="item in commandOptions"
          :key="item.name"
          clickable
          v-ripple
          class="rounded-borders q-mx-xs"
          @click="insertCommand(item)"
        >
          <q-item-section>{{ item.usage }}</q-item-section>
          <q-item-section side v-if="item.ownerOnly">
            <q-badge color="primary" label="owner" />
          </q-item-section>
        </q-item>
      </q-list>
    </q-card>
    <q-input
      ref="commandInput"
      v-model="command"
      dense
      outlined
      autofocus
      :placeholder="inputPlaceholder"
      class="command-input col q-ml-sm q-ml-md-md"
      @keyup.enter="onEnter"
    >
      <template #prepend>
        <q-icon name="terminal" color="primary" />
      </template>
      <template #append>
        <span
          v-if="showCounter"
          class="text-caption q-mr-xs"
          :class="overLimit ? 'text-negative' : 'text-grey-6'"
          >{{ commandLength }} / {{ MESSAGE_MAX_LENGTH }}</span
        >
        <q-btn
          round
          flat
          dense
          icon="send"
          color="primary"
          aria-label="Send command"
          :loading="isSubmitting"
          :disable="overLimit"
          @click="submitCommand"
        />
      </template>
    </q-input>

    <q-dialog v-model="helpOpen" @hide="commandInput?.focus()">
      <q-card class="help-dialog">
        <q-card-section class="row items-center justify-between no-wrap">
          <div class="ellipsis">
            <div class="text-h6">Commands</div>
            <div class="text-caption text-grey-6 ellipsis">{{
              helpContext
            }}</div>
          </div>
          <q-btn v-close-popup flat round dense icon="close" />
        </q-card-section>

        <q-separator />

        <q-list separator class="help-list scroll">
          <q-item v-for="item in availableCommands" :key="item.name">
            <q-item-section>
              <q-item-label class="text-weight-medium">{{
                item.usage
              }}</q-item-label>
              <q-item-label caption>{{ item.summary }}</q-item-label>
            </q-item-section>
            <q-item-section side v-if="item.ownerOnly">
              <q-badge color="primary" label="owner" />
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onUnmounted } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute, useRouter } from 'vue-router'
import UserMenu from '@/components/UserMenu.vue'
import { chatStore } from '@/store/chatStore'
import { userStore } from '@/store/userStore'
import { network } from '@/services/network'
import { socketService } from '@/services/socket'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const command = ref('')
const commandInput = ref(null)
const helpOpen = ref(false)
const isSubmitting = ref(false)

const currentChannelName = computed(() => {
  const channel = chatStore.textChannels.find(
    item => item.id === chatStore.activeChannel
  )
  return channel?.name || 'channel'
})
const currentChannel = computed(() =>
  chatStore.textChannels.find(item => item.id === chatStore.activeChannel)
)

const inputPlaceholder = computed(() =>
  route.path.includes('/chat/')
    ? `Write in #${currentChannelName.value}... use @ to mention`
    : 'Write a message or type /help'
)

const commands = [
  {
    name: 'help',
    usage: '/help',
    hasArgs: false,
    summary: 'Show the commands available right now',
    available: () => true
  },
  {
    name: 'join',
    usage: '/join channelName [private]',
    hasArgs: true,
    summary: 'Join a channel or create a new one',
    available: () => Boolean(chatStore.activeWorkspaceId)
  },
  {
    name: 'list',
    usage: '/list',
    hasArgs: false,
    summary: 'Show the members of this channel',
    available: channel => Boolean(channel)
  },
  {
    name: 'invite',
    usage: '/invite nickName',
    hasArgs: true,
    summary: 'Invite a user to this channel',
    available: channel =>
      Boolean(channel) && (channel.isOwner || !channel.private)
  },
  {
    name: 'revoke',
    usage: '/revoke nickName',
    hasArgs: true,
    ownerOnly: true,
    summary: 'Remove a user from your private channel',
    available: channel => Boolean(channel?.isOwner && channel.private)
  },
  {
    name: 'kick',
    usage: '/kick nickName',
    hasArgs: true,
    summary: 'Vote to kick a user out of this channel',
    available: channel =>
      Boolean(channel) && (channel.isOwner || !channel.private)
  },
  {
    name: 'quit',
    usage: '/quit',
    hasArgs: false,
    ownerOnly: true,
    summary: 'Close the channel you own',
    available: channel => Boolean(channel?.isOwner)
  },
  {
    name: 'cancel',
    usage: '/cancel',
    hasArgs: false,
    summary: 'Leave this channel',
    available: channel => Boolean(channel)
  }
]

const members = computed(() => chatStore.getMembers(userStore))
const availableCommands = computed(() => {
  const channel = route.path.includes('/chat/') ? currentChannel.value : null
  return commands.filter(item => item.available(channel))
})
const helpContext = computed(() => {
  const channel = route.path.includes('/chat/') ? currentChannel.value : null
  if (!channel) return 'No channel open'
  const role = channel.isOwner ? 'owner' : 'member'
  return `#${channel.name} · ${channel.private ? 'private' : 'public'} · ${role}`
})
const commandQuery = computed(() => {
  const match = command.value.match(/^\/(\w*)$/)
  return match ? match[1].toLowerCase() : null
})
const commandOptions = computed(() =>
  commandQuery.value === null
    ? []
    : availableCommands.value.filter(item =>
        item.name.startsWith(commandQuery.value)
      )
)
const mentionQuery = computed(() => {
  const match = command.value.match(/(?:^|\s)@(\w*)$/)
  return match ? match[1].toLowerCase() : null
})
const mentionOptions = computed(() => {
  if (!route.path.includes('/chat/') || mentionQuery.value === null) return []
  return members.value.filter(
    member =>
      member.id !== 'me' &&
      member.username.toLowerCase().startsWith(mentionQuery.value)
  )
})

const MESSAGE_MAX_LENGTH = 4000
const COUNTER_MIN_LENGTH = 2000
const TYPING_THROTTLE_MS = 100
const TYPING_KEEPALIVE_MS = 5000
const commandLength = computed(() => command.value.trim().length)
const showCounter = computed(() => commandLength.value >= COUNTER_MIN_LENGTH)
const overLimit = computed(() => commandLength.value > MESSAGE_MAX_LENGTH)
let typingChannelId = ''
let lastSentText = ''
let lastSentAt = 0
let typingTimer = null
let keepAliveTimer = null

const draftChannelId = computed(() => {
  const channel = currentChannel.value
  if (!route.path.includes('/chat/') || !channel || channel.invited) return ''
  return channel.id
})

function draftText(value) {
  return value.startsWith('/') || !value.trim() ? '' : value
}

function emitTyping(channelId, text) {
  clearTimeout(typingTimer)
  typingTimer = null
  socketService.sendTyping(channelId, text)
  typingChannelId = text ? channelId : ''
  lastSentText = text
  lastSentAt = Date.now()

  clearInterval(keepAliveTimer)
  keepAliveTimer = text
    ? setInterval(
        () => socketService.sendTyping(channelId, lastSentText),
        TYPING_KEEPALIVE_MS
      )
    : null
}

function stopTyping() {
  if (typingChannelId) emitTyping(typingChannelId, '')
  clearTimeout(typingTimer)
  typingTimer = null
}

function updateTyping() {
  const channelId = draftChannelId.value
  const text =
    channelId && userStore.status !== 'offline' ? draftText(command.value) : ''

  if (typingChannelId && typingChannelId !== channelId) stopTyping()
  if (!channelId) return
  if (!text) {
    stopTyping()
    return
  }
  if (text === lastSentText && typingChannelId === channelId) return

  const wait = TYPING_THROTTLE_MS - (Date.now() - lastSentAt)
  if (wait <= 0) {
    emitTyping(channelId, text)
  } else if (!typingTimer) {
    typingTimer = setTimeout(() => {
      typingTimer = null
      updateTyping()
    }, wait)
  }
}

watch([command, draftChannelId, () => userStore.status], updateTyping)

onUnmounted(() => {
  stopTyping()
  clearInterval(keepAliveTimer)
})

function insertMention(member) {
  command.value = command.value.replace(/@(\w*)$/, `@${member.username} `)
  commandInput.value?.focus()
}

function insertCommand(item) {
  command.value = `/${item.name}${item.hasArgs ? ' ' : ''}`
  commandInput.value?.focus()
}

function onEnter() {
  if (mentionOptions.value.length) {
    insertMention(mentionOptions.value[0])
    return
  }
  const [firstCommand] = commandOptions.value
  if (firstCommand && commandQuery.value !== firstCommand.name) {
    insertCommand(firstCommand)
    return
  }
  submitCommand()
}

async function submitCommand() {
  const value = command.value.trim()
  if (!value || isSubmitting.value) return

  isSubmitting.value = true
  let submitted = true
  try {
    if (value.startsWith('/')) {
      const commandHandled = await runCommand(value)
      if (!commandHandled && route.path.includes('/chat/')) {
        submitted = await sendMessage(value)
      } else if (!commandHandled) {
        $q.notify({
          type: 'info',
          message: 'Open a channel to send a message'
        })
        submitted = false
      }
    } else if (route.path.includes('/chat/')) {
      submitted = await sendMessage(value)
    } else {
      $q.notify({
        type: 'info',
        message: 'Open a channel to send a message'
      })
      submitted = false
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
    submitted = false
  } finally {
    isSubmitting.value = false
  }

  if (submitted && command.value.trim() === value) {
    command.value = ''
  }
  if (submitted) commandInput.value?.focus()
}

async function sendMessage(value) {
  if (userStore.status === 'offline') {
    $q.notify({
      type: 'info',
      message: 'You are offline. Switch to online to send messages'
    })
    return false
  }
  if (!network.online) {
    $q.notify({
      type: 'warning',
      message: 'No internet connection. Try again when you are back online'
    })
    return false
  }
  if (value.length > MESSAGE_MAX_LENGTH) {
    $q.notify({
      type: 'warning',
      message: `Message is too long: ${value.length} of ${MESSAGE_MAX_LENGTH} characters`
    })
    return false
  }
  try {
    await chatStore.addMessage(value)
    return true
  } catch (error) {
    $q.notify({ type: 'negative', message: error.message })
    return false
  }
}

async function runCommand(value) {
  const [name, ...args] = value.slice(1).split(/\s+/)
  const commandName = name.toLowerCase()

  if (commandName === 'help') {
    helpOpen.value = true
    return true
  }

  if (commandName === 'join' && !chatStore.activeWorkspaceId) {
    $q.notify({ type: 'info', message: 'Create a workspace first' })
    return true
  }

  if (commandName === 'join' && args[0]) {
    const channelName = args[0].toLowerCase()
    const isPrivate = args[1]?.toLowerCase() === 'private'
    if (args.length > 2 || (args[1] && !isPrivate)) {
      $q.notify({ type: 'info', message: 'Usage: /join channelName [private]' })
      return true
    }
    const channel = await chatStore.joinChannel(channelName, isPrivate)
    await router.push(chatStore.workspacePath(channel.name))
    $q.notify({
      type: 'positive',
      message: channel.created
        ? `Created ${isPrivate ? 'private ' : ''}channel #${channelName}`
        : `Joined #${channelName}`
    })
    return true
  }
  if (commandName === 'join') {
    $q.notify({ type: 'info', message: 'Usage: /join channelName [private]' })
    return true
  }

  if (commandName === 'list') {
    if (!route.path.includes('/chat/')) {
      $q.notify({ type: 'info', message: 'Open a channel to list its members' })
      return true
    }

    await chatStore.loadMembers()
    chatStore.openMembersDialog()
    return true
  }

  if (commandName === 'invite') {
    const username = (args[0] || '').replace(/^@/, '')
    if (!username || args.length > 1) {
      $q.notify({ type: 'info', message: 'Usage: /invite nickName' })
      return true
    }
    const result = await chatStore.inviteMember(username)
    $q.notify({
      type: 'positive',
      message: result?.restored
        ? `Access restored for @${username}`
        : `Invitation sent to @${username}`
    })
    return true
  }

  if (commandName === 'revoke' || commandName === 'kick') {
    const username = (args[0] || '').replace(/^@/, '')
    if (!username || args.length > 1) {
      $q.notify({
        type: 'info',
        message: `Usage: /${commandName} nickName`
      })
      return true
    }
    const result =
      commandName === 'revoke'
        ? await chatStore.revokeMember(username)
        : await chatStore.kickMember(username)
    $q.notify({
      type: 'positive',
      message: result?.message || `/${commandName} completed`
    })
    return true
  }

  if (commandName === 'quit') {
    if (args.length) {
      $q.notify({ type: 'info', message: 'Usage: /quit' })
      return true
    }
    const nextChannel = await chatStore.quitChannel()
    await router.push(
      nextChannel
        ? chatStore.workspacePath(nextChannel.name)
        : chatStore.workspacePath()
    )
    $q.notify({ type: 'positive', message: 'Channel closed' })
    return true
  }

  if (commandName === 'cancel') {
    if (!currentChannel.value) {
      $q.notify({ type: 'info', message: 'Open a channel first' })
      return true
    }

    const isOwner = currentChannel.value.isOwner === true
    const nextChannel = isOwner
      ? await chatStore.deleteActiveChannel()
      : await chatStore.leaveActiveChannel()
    await router.push(
      nextChannel
        ? chatStore.workspacePath(nextChannel.name)
        : chatStore.workspacePath()
    )
    $q.notify({
      type: 'positive',
      message: isOwner ? 'Channel cancelled' : 'You left the channel'
    })
    return true
  }

  return false
}
</script>

<style scoped>
.command-bar {
  width: 100%;
}

.account-slot {
  width: 79px;
  flex: 0 0 79px;
}

.help-dialog {
  width: 28rem;
  max-width: calc(100vw - 1.5rem);
}

.help-list {
  max-height: 60vh;
}

.mention-menu {
  left: 6rem;
  right: 1rem;
  bottom: 100%;
  z-index: 10;
  margin-bottom: 0.25;
}

@media (max-width: 1024px) {
  .command-bar {
    padding-right: 0.5rem;
  }

  .account-slot {
    width: 55px;
    flex-basis: 55px;
  }

  .mention-menu {
    left: 4rem;
    right: 0.5rem;
  }
}
</style>
