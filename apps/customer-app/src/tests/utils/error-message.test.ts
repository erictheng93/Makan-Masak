import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("customer-facing error copy", () => {
  it("keeps customer-facing error paths free of raw Error.message rendering", () => {
    // jsdom gives import.meta.url an http: scheme here, so anchor on __dirname.
    const appRoot = resolve(__dirname, "../../..");
    const files = [
      "src/utils/unknown.ts",
      "src/services/api.ts",
      "src/services/signedQrApi.ts",
      "src/stores/auth.ts",
      "src/stores/app.ts",
      "src/views/QRScanView.vue",
      "src/views/SignedOrderEntryView.vue",
      "src/views/VerifyEmailView.vue",
      "src/views/ForgotPasswordView.vue",
      "src/views/ResetPasswordView.vue",
      "src/views/GroupOrderJoinView.vue",
    ];

    for (const file of files) {
      const source = readFileSync(resolve(appRoot, file), "utf8");
      expect(source, file).not.toMatch(
        /(?:err|error) instanceof Error[^\n]*\.message|(?:err|error)\.message/,
      );
    }
  });
});
