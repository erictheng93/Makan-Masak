import { ref } from "vue";

export interface ConfirmModalOptions {
  type?: "danger" | "warning";
  title: string;
  message: string;
  confirmLabel: string;
  /** For questions where a plain "Cancel" could be read as the action. */
  cancelLabel?: string;
  /** Scannable detail under the message, one bulleted list per heading. */
  sections?: Array<{
    heading: string;
    items: string[];
    blocking?: boolean;
    /** A warning panel: something the reader loses and may not expect. */
    caution?: boolean;
  }>;
  /** Greys the confirm button, e.g. while a blocking condition holds. */
  confirmDisabled?: boolean;
  /** A way out to the page that resolves the condition; closes the modal. */
  link?: { to: string | { name: string }; label: string };
  /** An external explainer, opened in a new tab; does not close the modal. */
  help?: { href: string; label: string };
}

export interface ConfirmModalState extends ConfirmModalOptions {
  type: "danger" | "warning";
  resolve: (confirmed: boolean) => void;
}

const modalState = ref<ConfirmModalState | null>(null);

export function useConfirmModal() {
  function confirm(options: ConfirmModalOptions): Promise<boolean> {
    return new Promise((resolve) => {
      modalState.value = { type: "danger", ...options, resolve };
    });
  }

  function close(confirmed: boolean) {
    modalState.value?.resolve(confirmed);
    modalState.value = null;
  }

  return {
    modalState,
    confirm,
    close,
  };
}
