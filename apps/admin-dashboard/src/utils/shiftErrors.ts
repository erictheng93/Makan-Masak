import { markErrorHandled } from "@/utils/errorHandler";

/**
 * Shift and register failures come back as server prose or a bare code, which
 * means nothing to the person at the counter: say it in our own words.
 */
export const withShiftErrors =
  <A extends unknown[]>(
    action: (...args: A) => Promise<unknown>,
    show: (key: string) => void,
  ) =>
  async (...args: A): Promise<void> => {
    try {
      await action(...args);
    } catch (error) {
      markErrorHandled(error);
      const response = (
        error as {
          response?: { status?: number; data?: { error?: { code?: string } } };
        }
      ).response;
      show(
        response?.data?.error?.code === "REGISTER_HAS_OPEN_SHIFT"
          ? "pos.registerHasOpenShift"
          : response?.status === 403
            ? "errorPresentation.permissionDenied"
            : "pos.alerts.operationFailed",
      );
    }
  };
