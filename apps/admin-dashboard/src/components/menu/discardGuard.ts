import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useI18n } from "@/i18n";

/** Before closing a form: true when nothing was typed or the owner agrees to lose it. */
export function useDiscardGuard() {
  const { t } = useI18n();
  const { confirm } = useConfirmModal();
  let asking = false;
  return async (dirty: boolean): Promise<boolean> => {
    if (!dirty) return true;
    // Escape pressed twice must not replace the pending question.
    if (asking) return false;
    asking = true;
    try {
      return await confirm({
        type: "warning",
        title: t("menu.discard.title"),
        message: t("menu.discard.message"),
        confirmLabel: t("menu.discard.confirm"),
        cancelLabel: t("menu.discard.keep"),
      });
    } finally {
      asking = false;
    }
  };
}
