<template>
  <q-page class="flex flex-center column text-grey-6">
    <q-icon name="workspaces" size="3rem" class="q-mb-md" />
    <div class="text-subtitle1">You are not in any workspace yet</div>
    <div class="text-caption">Create one with the + button</div>
  </q-page>
</template>

<script setup>
import { onMounted } from 'vue'
import { chatStore } from '@/store/chatStore'

onMounted(() => {
  chatStore.workspaceRailVisible = true
})
</script>
