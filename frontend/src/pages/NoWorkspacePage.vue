<template>
  <q-page class="flex flex-center column text-grey-6 q-pa-md">
    <q-icon name="workspaces" size="3rem" class="q-mb-md" />
    <div class="text-subtitle1">You are not in any workspace yet</div>
    <div class="text-caption text-center">
      Create one with the + button, or ask a teammate to add you by your
      nickname <b>@{{ userStore.username }}</b>
    </div>
  </q-page>
</template>

<script setup>
import { onMounted } from 'vue'
import { chatStore } from '@/store/chatStore'
import { userStore } from '@/store/userStore'

onMounted(() => {
  chatStore.workspaceRailVisible = true
})
</script>
