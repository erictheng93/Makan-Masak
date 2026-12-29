import { afterEach, describe, expect, it, vi } from "vitest";
import type { SendEmail } from "@cloudflare/workers-types";
import { AlertService } from "./AlertService";
import type { Env } from "../types/env";

describe("email alert delivery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("creates a Cloudflare email channel when the binding and recipient exist", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "cf-alert-1" });
    await new AlertService({
      ALERT_EMAIL_TO: "ops@example.com",
      NOTIFICATION_EMAIL: { send } as unknown as SendEmail,
      NOTIFICATION_FROM_EMAIL: "alerts@makanmasak.com",
    } as Env).sendAlert({
      title: "Check",
      message: "Alert body",
      severity: "warning",
    });

    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "ops@example.com",
        from: "alerts@makanmasak.com",
        subject: "[WARNING] Check",
      }),
    );
  });

  it("logs a failed delivery without throwing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn().mockRejectedValue(new Error("mailbox rejected"));

    await expect(
      new AlertService({
        ALERT_EMAIL_TO: "ops@example.com",
        NOTIFICATION_EMAIL: { send } as unknown as SendEmail,
      } as Env).sendAlert({
        title: "Check",
        message: "Alert body",
        severity: "warning",
      }),
    ).resolves.toBeUndefined();

    expect(send).toHaveBeenCalledOnce();
    expect(errorSpy).toHaveBeenCalledWith(
      '[Alert] Failed to send "Check":',
      expect.any(Error),
    );
  });

  it("does not send alert email without the Cloudflare binding", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await new AlertService({
      ALERT_EMAIL_TO: "ops@example.com",
    } as Env).sendAlert({
      title: "Check",
      message: "Alert body",
      severity: "warning",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith("No alert channels configured");
    expect(warnSpy).toHaveBeenCalledWith(
      "No alert channels available, skipping alert:",
      "Check",
    );
  });
});

describe("systemError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("surfaces the wrapped cause so a Drizzle 'Failed query' alert names the D1 error", async () => {
    // The channel-less AlertService warns on construction; sendAlert is stubbed.
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const service = new AlertService({} as Env);
    const sendAlert = vi.spyOn(service, "sendAlert").mockResolvedValue();

    await service.systemError(
      new Error("Failed query: select ...", {
        cause: new Error("D1_ERROR: Network connection lost."),
      }),
      "Cron Job Execution",
    );

    expect(sendAlert).toHaveBeenCalledOnce();
    expect(sendAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          Cause: "Error: D1_ERROR: Network connection lost.",
        }),
      }),
    );
  });
});
