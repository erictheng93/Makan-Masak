<template>
  <section
    class="ui-panel p-6 text-center"
    data-testid="module-unavailable"
    role="status"
  >
    <p class="text-base font-semibold text-ios-text">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
defineProps<{ message: string }>();
</script>
