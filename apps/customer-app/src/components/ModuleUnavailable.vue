<template>
  <section
    class="ui-panel p-4 text-center"
    data-testid="module-unavailable"
    role="status"
  >
    <p class="text-sm font-semibold">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
defineProps<{ message: string }>();
</script>
