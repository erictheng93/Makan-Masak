import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { passwordResetTokens } from "@makanmasak/database";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import management from "../../../../management-api/src/index";
import type { ManagementEnv } from "../../../../management-api/src/types";
import { createManagementDb } from "../../../../management-api/src/__tests__/helpers/management-db";
import { readData, readEnvelope } from "../helpers/read-json";

const NEW_PASSWORD = "Owner@2026Setup";
const CSRF_TOKEN = "c".repeat(64);

describe("management onboarding owner activation — real API contract", () => {
  let testApp: RealIntegrationTestApp;
  let seed: ReturnType<typeof buildSeedHelpers>;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp({
      env: { DEV_CORS_ORIGINS: "https://test" },
    });
    seed = buildSeedHelpers(testApp.testDb);
  });

  afterAll(async () => {
    if (testApp) await testApp.dispose();
  });

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
  });

  async function createOwnerAndToken(expiresAt: Date) {
    const restaurant = await seed.restaurant({
      isAvailable: false,
      address: "Onboarding GPS 24.147736, 120.673648",
    });
    const username = `onboarding-owner-${crypto.randomUUID().slice(0, 8)}`;
    const owner = await seed.user({
      username,
      role: 1,
      restaurantId: restaurant.id,
      isVerified: false,
      passwordHash: await bcrypt.hash(crypto.randomUUID(), 10),
    });
    const token = crypto.randomUUID();
    await testApp.testDb.drizzle.insert(passwordResetTokens).values({
      userId: owner.id,
      token,
      tokenType: "email",
      userAgent: "management-onboarding",
      expiresAt,
      usedAt: null,
      createdAt: new Date(),
    });
    return { restaurant, owner, token };
  }

  async function resetPassword(token: string) {
    return testApp.app.fetch(
      new Request("https://test/api/v1/auth/reset-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "test",
          origin: "https://test",
          "x-csrf-token": CSRF_TOKEN,
          cookie: `csrf_token=${CSRF_TOKEN}`,
        },
        body: JSON.stringify({
          token,
          newPassword: NEW_PASSWORD,
          confirmPassword: NEW_PASSWORD,
        }),
      }),
    );
  }

  it("accepts a management-issued setup token, consumes it, and logs the owner in", async () => {
    const { restaurant, owner, token } = await createOwnerAndToken(
      new Date(Date.now() + 24 * 60 * 60 * 1000),
    );

    const reset = await resetPassword(token);
    expect(reset.status).toBe(200);
    expect((await readEnvelope(reset)).success).toBe(true);

    const tokenRow = await testApp.env.DB.prepare(
      "SELECT used_at_ms FROM password_reset_tokens WHERE token = ?",
    )
      .bind(token)
      .first<{ used_at_ms: number | null }>();
    expect(tokenRow?.used_at_ms).toBeGreaterThan(0);
    const userRow = await testApp.env.DB.prepare(
      "SELECT token_version FROM users WHERE id = ?",
    )
      .bind(owner.id)
      .first<{ token_version: number }>();
    expect(userRow?.token_version).toBe(2);

    const login = await testApp.app.fetch(
      new Request("https://test/api/v1/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: owner.username,
          password: NEW_PASSWORD,
        }),
      }),
    );
    expect(login.status).toBe(200);
    const loginBody = await readEnvelope<{
      token: string;
      user: { role: number; restaurantId: string };
    }>(login);
    expect(loginBody.data?.token).toBeTruthy();
    expect(loginBody.data?.user).toMatchObject({
      role: 1,
      restaurantId: restaurant.id,
    });
    expect((await resetPassword(token)).status).toBe(400);
  });

  it("takes one applicant from emailed links to the owner's first guest order", async ({
    onTestFinished,
  }) => {
    const control = createManagementDb();
    onTestFinished(() => {
      control.raw().close();
    });
    const email = "first-order@example.test";
    const inbox: { to: string; text: string }[] = [];
    const env: ManagementEnv = {
      NODE_ENV: "test",
      API_VERSION: "v1",
      LOG_LEVEL: "error",
      API_BASE_URL: "https://test",
      CORS_ORIGIN: "https://test",
      ADMIN_APP_URL: "https://admin.test",
      ONBOARDING_APP_URL: "https://apply.test",
      JWT_SECRET: testApp.env.JWT_SECRET,
      CF_API_TOKEN: "test",
      CF_ACCOUNT_ID: "test",
      MANAGEMENT_DB: control as unknown as D1Database,
      PLATFORM_DB: testApp.env.DB,
      CACHE_KV: testApp.env.CACHE_KV,
      DEPLOYMENT_STATUS_KV: testApp.env.CACHE_KV,
      BUNDLE_STORAGE: testApp.env.IMAGES_BUCKET,
      ONBOARDING_EMAIL_ENABLED: "true",
      ONBOARDING_EMAIL_FROM: "onboarding@example.test",
      ONBOARDING_NOTIFICATION_EMAIL: {
        send: async (mail: { to: string; text: string }) => {
          inbox.push(mail);
        },
      } as unknown as SendEmail,
    };
    function request(
      path: string,
      method: string,
      body?: unknown,
      token?: string,
    ) {
      return new Request(`https://test/api/v1${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          host: "test",
          origin: "https://test",
          "x-csrf-token": CSRF_TOKEN,
          cookie: `csrf_token=${CSRF_TOKEN}`,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
    }
    const submitted = await management.fetch(
      request("/onboarding/applications", "POST", {
        businessName: "First Order Kitchen",
        contactName: "Tan Mei",
        contactEmail: email,
        contactPhone: "0912345678",
        address: "文華路 100 號",
        city: "臺中市",
        countryCode: "TW",
        latitude: 24.147736,
        longitude: 120.673648,
        planId: "trial",
      }),
      env,
    );
    expect(submitted.status).toBe(202);
    expect(inbox).toHaveLength(1);
    expect(inbox[0].to).toBe(email);
    const statusLink = new URL(
      inbox[0].text.match(/https:\/\/apply\.test\/status\/\S+/)![0],
    );
    const applicationId = statusLink.pathname.split("/").pop();
    const status = await management.fetch(
      new Request(
        `https://test/api/v1/onboarding/applications/${applicationId}`,
        {
          headers: { "X-Onboarding-Secret": statusLink.hash.slice(1) },
        },
      ),
      env,
    );
    expect(await readData(status)).toMatchObject({ status: "submitted" });
    const exchange = await management.fetch(
      request("/auth/exchange", "POST", {
        token: await testApp.authHelper.adminToken(),
      }),
      env,
    );
    const admin = await readData<{ token: string }>(exchange);
    const approved = await management.fetch(
      request(
        `/admin/onboarding/applications/${applicationId}/approve`,
        "POST",
        {},
        admin.token,
      ),
      env,
    );
    expect(approved.status).toBe(200);
    expect(inbox).toHaveLength(2);
    expect(inbox[1].to).toBe(email);
    const setup = new URL(
      inbox[1].text.match(/https:\/\/admin\.test\/reset-password\?\S+/)![0],
    );
    expect((await resetPassword(setup.searchParams.get("token")!)).status).toBe(
      200,
    );
    const login = await testApp.app.fetch(
      request("/auth/login", "POST", {
        username: inbox[1].text.match(/店主帳號：(\S+)/)![1],
        password: NEW_PASSWORD,
      }),
    );
    const owner = await readData<{
      token: string;
      user: { restaurantId: string; role: number };
    }>(login);
    expect(owner.user.role).toBe(1);
    const id = owner.user.restaurantId;
    const ownerRequest = (path: string, method: string, body?: unknown) =>
      testApp.app.fetch(request(path, method, body, owner.token));
    const category = await readData<{ id: number }>(
      await ownerRequest(`/menu/${id}/categories`, "POST", { name: "麵食" }),
    );
    const item = await readData<{ id: number }>(
      await ownerRequest(`/menu/${id}/items`, "POST", {
        name: "牛肉麵",
        categoryId: category.id,
        price: 120,
        isAvailable: true,
      }),
    );
    await readData(
      await ownerRequest(`/restaurants/${id}`, "PUT", {
        isAvailable: true,
        supportsTakeaway: true,
        settings: { allowGuestOrders: true },
      }),
    );
    expect(
      (
        await ownerRequest(`/restaurants/${id}/shop-mode`, "PUT", {
          enabled: true,
        })
      ).status,
    ).toBe(200);
    const qr = await readData<{ qrCode: string }>(
      await ownerRequest(`/restaurants/${id}/qr/shop`, "GET"),
    );
    expect(qr.qrCode).toMatch(/^SHOP-/);
    const menu = await readData<{ menuItems: { id: number; name: string }[] }>(
      await testApp.app.fetch(request(`/menu/${id}`, "GET")),
    );
    expect(menu.menuItems).toMatchObject([{ id: item.id, name: "牛肉麵" }]);
    const created = await readData<{
      order: { id: string; orderNumber: string };
    }>(
      await testApp.app.fetch(
        request("/guest-orders", "POST", {
          restaurantId: id,
          shopQrCode: qr.qrCode,
          orderType: "shop",
          items: [{ menuItemId: menu.menuItems[0].id, quantity: 1 }],
          guestName: "Guest",
          phoneLastDigits: "1234",
        }),
      ),
    );
    expect(
      await readData(await ownerRequest(`/orders/${created.order.id}`, "GET")),
    ).toMatchObject({
      id: created.order.id,
      orderNumber: created.order.orderNumber,
      restaurantId: id,
    });
  });

  it("rejects an expired management-issued setup token", async () => {
    const { token } = await createOwnerAndToken(new Date(Date.now() - 1_000));
    expect((await resetPassword(token)).status).toBe(400);
  });
});
