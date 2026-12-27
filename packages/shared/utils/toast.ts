interface Toast {
  content: unknown;
  type?: string;
}

/**
 * vue-toastification's `filterBeforeCreate`: when several requests of a page
 * fail together, the message shows once instead of covering the page.
 */
export const skipRepeatedToast = <T extends Toast>(
  toast: T,
  shown: Toast[],
): T | false =>
  !shown.some(
    ({ content, type }) => content === toast.content && type === toast.type,
  ) && toast;
