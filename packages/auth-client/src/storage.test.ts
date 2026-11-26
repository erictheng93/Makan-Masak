import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrefixedStorage } from "./storage";

function installLocalStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  });
}

function installSessionStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  });
}

describe("createPrefixedStorage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.unstubAllGlobals();
    installLocalStorage();
    installSessionStorage();
  });

  it("stores access tokens and users but never persists refresh tokens", () => {
    const storage = createPrefixedStorage("customer");

    storage.setToken("token-1");
    storage.setRefreshToken("refresh-1");
    storage.setUser({ id: "user-1" });

    expect(localStorage.getItem("customer_auth_token")).toBe("token-1");
    expect(localStorage.getItem("customer_refresh_token")).toBeNull();
    expect(storage.getRefreshToken()).toBeNull();
    expect(storage.getUser<{ id: string }>()).toEqual({ id: "user-1" });

    storage.clearAll();
    expect(storage.getToken()).toBeNull();
    expect(storage.getRefreshToken()).toBeNull();
    expect(storage.getUser()).toBeNull();
  });

  it("supports app-specific key overrides and invalid user JSON", () => {
    const storage = createPrefixedStorage("auth", {
      token: "auth_token",
      refreshToken: "auth_refresh_token",
      user: "auth_user",
    });

    localStorage.setItem("auth_user", "{bad json");
    storage.setToken("token-2");
    storage.setRefreshToken("refresh-2");

    expect(storage.getToken()).toBe("token-2");
    expect(localStorage.getItem("auth_refresh_token")).toBeNull();
    expect(storage.getUser()).toBeNull();
  });

  it("can keep access tokens in memory instead of localStorage", () => {
    const storage = createPrefixedStorage(
      "auth",
      {
        token: "auth_token",
        refreshToken: "auth_refresh_token",
        user: "auth_user",
      },
      "memory",
    );

    storage.setToken("memory-token");
    storage.setRefreshToken("refresh-2");

    expect(storage.getToken()).toBe("memory-token");
    expect(localStorage.getItem("auth_token")).toBeNull();
    expect(localStorage.getItem("auth_refresh_token")).toBeNull();

    storage.clearAll();
    expect(storage.getToken()).toBeNull();
  });

  it("can keep access tokens in sessionStorage for reload-tolerant dev sessions", () => {
    const storage = createPrefixedStorage(
      "auth",
      {
        token: "auth_token",
        refreshToken: "auth_refresh_token",
        user: "auth_user",
      },
      "sessionStorage",
    );

    localStorage.setItem("auth_token", "stale-local-token");
    sessionStorage.setItem("auth_refresh_token", "stale-refresh-token");

    storage.setToken("session-token");
    storage.setRefreshToken("refresh-2");

    expect(storage.getToken()).toBe("session-token");
    expect(sessionStorage.getItem("auth_token")).toBe("session-token");
    expect(localStorage.getItem("auth_token")).toBeNull();
    expect(localStorage.getItem("auth_refresh_token")).toBeNull();
    expect(sessionStorage.getItem("auth_refresh_token")).toBeNull();

    storage.clearAll();
    expect(storage.getToken()).toBeNull();
  });
});
