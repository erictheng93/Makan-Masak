<script lang="ts">
/** Open dialogs, oldest first; only the last one answers the keyboard and Back. */
const openDialogs: { close: () => void }[] = [];

interface BackWatcher {
  onclose: (() => void) | null;
  destroy(): void;
}
let backWatcher: BackWatcher | undefined;

/**
 * Android's Back closes the dialog on top instead of leaving the page. Only
 * Chrome has CloseWatcher; in other browsers Back keeps its usual meaning.
 */
function watchBack() {
  const { CloseWatcher } = globalThis as {
    CloseWatcher?: new () => BackWatcher;
  };
  if (!CloseWatcher || Boolean(backWatcher) === openDialogs.length > 0) return;
  if (backWatcher) {
    backWatcher.destroy();
    backWatcher = undefined;
    return;
  }
  backWatcher = new CloseWatcher();
  backWatcher.onclose = () => {
    // Used up. Watch again if a dialog is still open: one below this one, or
    // this one because it asks before it closes.
    backWatcher = undefined;
    openDialogs.at(-1)?.close();
    void nextTick(watchBack);
  };
}
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';
</script>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { useUiLabels } from "../utils/ui-labels";

defineOptions({ inheritAttrs: false });
const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    size?: "sm" | "md" | "lg" | "xl";
    /** Ignore backdrop clicks: a stray tap must not discard what was typed. */
    persistent?: boolean;
    /** Render the panel as a <form>, so the footer button submits it. */
    form?: boolean;
  }>(),
  { size: "md" },
);
const emit = defineEmits<{ close: []; submit: [event: Event] }>();

const label = useUiLabels();
const titleId = useId();
const root = ref<HTMLElement>();
const body = ref<HTMLElement>();
const self = { close: () => emit("close") };
/** Place in the pile: a dialog opened later lies above, whatever the DOM order. */
const layer = ref(0);
let opener: HTMLElement | null = null;

const controls = (within = root.value) =>
  Array.from(within?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);

function onKeydown(event: KeyboardEvent) {
  if (openDialogs.at(-1) !== self || event.isComposing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    emit("close");
  }
  if (event.key !== "Tab") return;
  const items = controls();
  const edge = event.shiftKey ? items[0] : items.at(-1);
  const active = document.activeElement;
  const outside = active === root.value || !root.value?.contains(active);
  if (items.length && !outside && active !== edge) return;
  event.preventDefault();
  (event.shiftKey ? items.at(-1) : items[0])?.focus();
}

function release() {
  const index = openDialogs.indexOf(self);
  if (index < 0) return;
  openDialogs.splice(index, 1);
  watchBack();
  document.removeEventListener("keydown", onKeydown);
  if (opener?.isConnected) opener.focus();
}

watch(
  () => props.open,
  async (open) => {
    if (!open) return release();
    opener = document.activeElement as HTMLElement | null;
    layer.value = openDialogs.push(self);
    watchBack();
    document.addEventListener("keydown", onKeydown);
    await nextTick();
    const start =
      root.value?.querySelector<HTMLElement>("[autofocus]") ??
      controls(body.value)[0] ??
      root.value;
    start?.focus();
  },
  { immediate: true, flush: "post" },
);
onBeforeUnmount(release);
</script>

<template>
  <Teleport to="body">
    <Transition name="ui-dialog">
      <div
        v-if="open"
        ref="root"
        class="ui-dialog"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        :style="{ zIndex: 50 + layer }"
        v-bind="$attrs"
      >
        <div
          class="ui-dialog-backdrop"
          data-dialog-backdrop
          @click="persistent || emit('close')"
        />
        <component
          :is="form ? 'form' : 'div'"
          class="ui-dialog-panel"
          :data-size="size"
          @submit.prevent="emit('submit', $event)"
        >
          <header>
            <h2 :id="titleId">{{ title }}</h2>
            <button
              type="button"
              class="btn-ghost btn-icon"
              :aria-label="label('close')"
              @click="emit('close')"
            >
              <svg
                class="ui-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </header>
          <div ref="body" class="ui-dialog-body">
            <slot />
          </div>
          <footer v-if="$slots.footer">
            <slot name="footer" />
          </footer>
        </component>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ui-dialog {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  outline: none;
}
.ui-dialog-backdrop {
  position: absolute;
  inset: 0;
  background: rgb(0 0 0 / 45%);
}
/* A sheet on phones, a centred panel from 640px. */
.ui-dialog-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  inline-size: 100%;
  max-block-size: 92vh;
  max-block-size: 92dvh;
  padding-block-end: env(safe-area-inset-bottom);
  overflow: hidden;
  color: var(--ui-ink);
  background: var(--ui-raised);
  border-radius: 1.25rem 1.25rem 0 0;
  box-shadow: var(--shadow-float);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.75rem 0.75rem 0.5rem 1.5rem;
}
h2 {
  min-inline-size: 0;
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.ui-dialog-body {
  flex: 1;
  min-block-size: 0;
  padding: 0.5rem 1.5rem 1.5rem;
  overflow-y: auto;
  overscroll-behavior: contain;
}
/* The dialog is the card, so a page's panel shown in one is only its content. */
.ui-dialog-body :deep(.ui-panel) {
  margin-inline: -1rem;
  background: none;
  box-shadow: none;
}
footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.75rem;
  padding: 1rem 1.5rem;
  border-block-start: 1px solid var(--ui-separator);
}
@media (max-width: 639px) {
  footer :slotted(:is(button, a)) {
    flex: 1;
  }
}
@media (min-width: 640px) {
  .ui-dialog {
    align-items: center;
    padding: 1.5rem;
  }
  .ui-dialog-panel {
    max-inline-size: 32rem;
    max-block-size: 100%;
    border-radius: 1.25rem;
  }
  .ui-dialog-panel[data-size="sm"] {
    max-inline-size: 25rem;
  }
  .ui-dialog-panel[data-size="lg"] {
    max-inline-size: 48rem;
  }
  .ui-dialog-panel[data-size="xl"] {
    max-inline-size: 64rem;
  }
}
.ui-dialog-enter-active,
.ui-dialog-leave-active {
  transition: opacity 0.2s ease-out;
}
.ui-dialog-enter-active .ui-dialog-panel,
.ui-dialog-leave-active .ui-dialog-panel {
  transition: transform 0.2s ease-out;
}
.ui-dialog-enter-from,
.ui-dialog-leave-to {
  opacity: 0;
}
.ui-dialog-enter-from .ui-dialog-panel,
.ui-dialog-leave-to .ui-dialog-panel {
  transform: translateY(1rem);
}
</style>

<style>
html:has(.ui-dialog) {
  overflow: hidden;
}
</style>
