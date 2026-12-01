import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { D1DatabaseAdapter } from "../../../../tests/helpers/d1-adapter";
import monitoring from "./monitoring";
import health from "./health";

it("lists the latest checks for active tenants and averages all timed checks per hour", async () => {
  const sqlite = new Database(":memory:");
  try {
    sqlite.exec(`
      CREATE TABLE tenants (id TEXT PRIMARY KEY, business_name TEXT, subdomain TEXT, status TEXT, deployed_version TEXT);
      CREATE TABLE health_checks (id TEXT PRIMARY KEY, tenant_id TEXT, status TEXT, response_time_ms INTEGER, checked_at TEXT, details TEXT);
      CREATE INDEX idx_health_checks_tenant_checked ON health_checks(tenant_id, checked_at DESC);
      INSERT INTO tenants VALUES ('a', 'A', 'a', 'active', NULL), ('b', 'B', 'b', 'active', NULL), ('c', 'C', 'c', 'pending', NULL);
      INSERT INTO health_checks VALUES
        ('1', 'a', 'healthy', 100, strftime('%Y-%m-%dT%H:00:00Z', 'now'), NULL),
        ('2', 'a', 'healthy', 200, strftime('%Y-%m-%dT%H:00:01Z', 'now'), NULL),
        ('3', 'a', 'down', NULL, strftime('%Y-%m-%dT%H:00:02Z', 'now'), NULL),
        ('4', 'a', 'degraded', 600, strftime('%Y-%m-%dT%H:00:03Z', 'now'), NULL),
        ('5', 'a', 'down', 999, strftime('%Y-%m-%dT00:00:00Z', 'now', '-1 day'), NULL),
        ('6', 'c', 'down', 123, strftime('%Y-%m-%dT%H:00:00Z', 'now'), NULL);
    `);
    const env = {
      MANAGEMENT_DB: new D1DatabaseAdapter(sqlite) as unknown as D1Database,
      DEPLOYMENT_STATUS_KV: { put: vi.fn() },
    };
    const list = await health.request("/tenants", {}, env);
    await expect(list.json()).resolves.toMatchObject({
      data: {
        tenants: [
          {
            tenantId: "a",
            health: { status: "degraded", responseTimeMs: 600 },
          },
          {
            tenantId: "b",
            health: { status: "unknown", responseTimeMs: null },
          },
        ],
      },
    });
    // Cut off at noon yesterday, independent of the hour when the suite runs.
    const hours = new Date().getUTCHours() + 12;
    const timeline = await monitoring.request(
      `/health/timeline?hours=${hours}&tenantId=a`,
      {},
      env,
    );
    await expect(timeline.json()).resolves.toMatchObject({
      data: {
        timeline: [{ healthy: 2, degraded: 1, down: 1, avgResponseTime: 300 }],
      },
    });
    const report = await health.request(
      "/report",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: "a",
          status: "healthy",
          responseTimeMs: 0,
        }),
      },
      env,
    );
    expect(report.status).toBe(200);
    expect(
      sqlite
        .prepare(
          "SELECT response_time_ms FROM health_checks ORDER BY rowid DESC LIMIT 1",
        )
        .get(),
    ).toEqual({ response_time_ms: 0 });
  } finally {
    sqlite.close();
  }
});
