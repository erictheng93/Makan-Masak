import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEnvironment } from "./environment";

describe("print agent environment", () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "print-env-"));
    path = join(directory, ".env");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  });

  it("allows a missing file", () => {
    expect(() => loadEnvironment(path)).not.toThrow();
  });

  it("loads file values without replacing process values", () => {
    vi.stubEnv("PRINT_ENV_TEST_NEW", undefined);
    vi.stubEnv("PRINT_ENV_TEST_EXISTING", "system");
    writeFileSync(
      path,
      "PRINT_ENV_TEST_NEW=file\nPRINT_ENV_TEST_EXISTING=file\n",
    );
    loadEnvironment(path);
    expect(process.env.PRINT_ENV_TEST_NEW).toBe("file");
    expect(process.env.PRINT_ENV_TEST_EXISTING).toBe("system");
  });

  it("propagates permission errors", () => {
    const denied = Object.assign(new Error("permission denied"), {
      code: "EACCES",
    });
    vi.spyOn(process, "loadEnvFile").mockImplementation(() => {
      throw denied;
    });
    expect(() => loadEnvironment(path)).toThrow(denied);
  });
});
