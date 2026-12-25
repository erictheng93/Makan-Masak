<template>
  <div class="space-y-4">
    <section v-for="group in groups" :key="group.label">
      <h4 class="font-semibold">{{ group.label }}</h4>
      <ul class="divide-y divide-ios-separator">
        <li
          v-for="vendor in group.vendors"
          :key="vendor.restaurantId"
          class="ui-toolbar justify-between py-2"
        >
          <span>{{ vendorGapName(vendor) }}</span>
          <span class="ui-toolbar !gap-2">
            <button
              v-for="action in group.fixes"
              :key="action.testid"
              type="button"
              class="btn-secondary btn-sm"
              :data-testid="`${action.testid}-${vendor.restaurantId}`"
              @click="action.run(vendor)"
            >
              {{ action.label }}
            </button>
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { vendorGapName, type GapGroup } from "./marketGaps";

defineProps<{ groups: GapGroup[] }>();
</script>
