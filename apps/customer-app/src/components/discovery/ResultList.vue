<template>
  <!-- One panel of rows on a phone; separate cards in columns from 768px. -->
  <div
    class="divide-y divide-ios-separator rounded-2xl bg-white shadow-card md:grid md:grid-cols-2 md:gap-4 md:divide-y-0 md:rounded-none md:bg-transparent md:shadow-none lg:grid-cols-3 md:[&>*]:rounded-2xl md:[&>*]:bg-white md:[&>*]:shadow-card"
  >
    <slot />
  </div>
</template>
