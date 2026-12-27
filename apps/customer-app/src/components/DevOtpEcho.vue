<template>
  <p class="mt-2 text-xs text-ios-secondary">Dev OTP: {{ otp }}</p>
</template>

<script setup lang="ts">
defineProps<{
  otp: string;
}>();
</script>
