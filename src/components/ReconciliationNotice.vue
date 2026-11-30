<template>
  <p class="small text-warning">{{ status }}</p>
</template>

<script setup lang="ts">
defineProps({
  status: { type: String, required: true }
})
</script>
