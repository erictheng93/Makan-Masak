import { afterEach, describe, expect, it, vi } from "vitest";
import { getInitialLoginCredentials } from "./loginDefaults";

describe("getInitialLoginCredentials", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("prefills the local development demo account with the seeded password", () => {
    vi.stubEnv("DEV", true);

    // scripts/seed-local.sql hashes this password for the `admin` user.
    expect(getInitialLoginCredentials()).toEqual({
      username: "admin",
      password: "admin123",
    });
  });

  it("never prefills credentials outside development builds", () => {
    vi.stubEnv("DEV", false);

    expect(getInitialLoginCredentials()).toEqual({
      username: "",
      password: "",
    });
  });
});
