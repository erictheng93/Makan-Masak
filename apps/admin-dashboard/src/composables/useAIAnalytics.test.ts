import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock("@/i18n", () => ({ t: (key: string) => key }));
vi.mock("@/utils/errorHandler", () => ({ markErrorHandled: vi.fn() }));

import { api } from "@/services/api";
import { markErrorHandled } from "@/utils/errorHandler";
import { useAIAnalytics } from "./useAIAnalytics";

// The failure paths below are driven on purpose and the code logs each one.
const silencedConsole: Array<{ mockRestore: () => void }> = [];
beforeEach(() => {
  for (const method of ["error"] as const) {
    silencedConsole.push(
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
  }
});
afterEach(() => {
  silencedConsole.splice(0).forEach((spy) => spy.mockRestore());
});

describe("useAIAnalytics", () => {
  it("preserves an API error code when report generation fails", async () => {
    vi.mocked(api.post).mockRejectedValueOnce({
      response: {
        data: {
          error: {
            code: "AI_PROVIDER_NOT_CONFIGURED",
            message: "AI provider not configured.",
          },
        },
      },
    });

    const { generateReport, error, errorCode } = useAIAnalytics();

    await expect(
      generateReport("restaurant-1", { range: "30d" }),
    ).resolves.toBeNull();
    expect(error.value).toBe("aiAnalytics.providerNotConfiguredTitle");
    expect(errorCode.value).toBe("AI_PROVIDER_NOT_CONFIGURED");
  });

  it("explains a refused save or test in the reader's language", async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 403 } });
    const { saveConfig, testProvider } = useAIAnalytics();

    await expect(saveConfig({} as never)).resolves.toEqual({
      success: false,
      message: "errorPresentation.permissionDenied",
    });
    await expect(testProvider({} as never)).resolves.toEqual({
      success: false,
      error: "errorPresentation.permissionDenied",
    });
  });

  it("shows a rejected key in our words and adds no toast", async () => {
    const refused = {
      response: {
        status: 400,
        data: { error: { code: "AI_PROVIDER_TEST_FAILED" } },
      },
    };
    vi.mocked(api.post)
      .mockRejectedValueOnce(refused)
      .mockResolvedValueOnce({
        data: { success: false, error: "invalid x-api-key" },
      } as never);
    const { saveConfig, testProvider } = useAIAnalytics();

    await expect(saveConfig({} as never)).resolves.toEqual({
      success: false,
      message: "aiConfig.providerTestFailed",
    });
    expect(markErrorHandled).toHaveBeenCalledWith(refused);
    await expect(testProvider({} as never)).resolves.toEqual({
      success: false,
      error: "aiConfig.providerTestFailed",
    });
  });
});
