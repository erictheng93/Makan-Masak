import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import {
  DEFAULT_ALERT_RULES,
  MonitoringService,
  createMonitoringService,
} from "./MonitoringService";

function createKV() {
  const values = new Map<string, string>();

  return {
    values,
    kv: {
      get: vi.fn(async (key: string) => values.get(key) ?? null),
      put: vi.fn(
        async (
          key: string,
          value: string,
          _options?: { expirationTtl?: number },
        ) => {
          values.set(key, value);
        },
      ),
      delete: vi.fn(async (key: string) => {
        values.delete(key);
      }),
      list: vi.fn(async () => ({
        keys: Array.from(values.keys()).map((name) => ({ name })),
      })),
      // The assertions below read `.mock` off these, so the stub keeps its
      // vi.fn types alongside the binding's.
    } as unknown as KVNamespace & {
      get: Mock;
      put: Mock;
      delete: Mock;
      list: Mock;
    },
  };
}

/** Mirrors HEALTH_PROBE_TTL_MS in the service. */
const HEALTH_PROBE_WINDOW_MS = 10_000;
const VALID_QR_SIGNING_KEY = "test-qr-signing-key-with-32-plus-chars";

describe("MonitoringService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T00:00:00.000Z"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("OK", { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  // Regression: recordApiRequest used to end in saveMetrics(), putting the
  // whole metrics object into one KV key on every API request. That was ~355ms
  // of blocking KV write on the critical path of every endpoint, it exceeded
  // KV's 1-write-per-second-per-key limit, and it burned a KV write per
  // request. The per-request record belongs in Analytics Engine, which
  // advancedAnalyticsMiddleware already writes inside waitUntil.
  it("does not touch KV on the request path", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await service.recordApiRequest(100, 200, "/health");
    await service.recordApiRequest(700, 200, "/orders");

    expect(kv.put).not.toHaveBeenCalled();
  });

  it("still records server failures as alerts", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await service.recordApiRequest(120, 500, "/orders");

    // 5xx still goes through recordError, which is rare enough to persist --
    // as a recent alert, not as the whole metrics object.
    const writtenKeys = kv.put.mock.calls.map(([key]) => key);
    expect(writtenKeys).toContain("_recent_alerts");
    expect(writtenKeys).not.toContain("_system_metrics");
  });

  it("records server API failures as critical alerts", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await service.recordApiRequest(1200, 503, "/orders");

    await expect(service.getMetrics()).resolves.toMatchObject({
      apiMetrics: {
        totalRequests: 1,
        averageResponseTime: 1200,
        slowRequestCount: 1,
      },
      errorMetrics: {
        totalErrors: 1,
        criticalErrors: 1,
        errorsByType: { api_error: 1 },
      },
    });
    // 全平台共用一把 _recent_alerts key，訊息裡的請求路徑會帶著別的租戶的
    // restaurant/order id，所以存下去之前先洗掉路徑。
    await expect(service.getRecentAlerts()).resolves.toEqual([
      expect.objectContaining({
        title: "CRITICAL: api_error",
        message: "503 error on [redacted-path]",
        severity: "critical",
        type: "slack",
      }),
    ]);
  });

  it("records database, cache, and error metrics", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await service.recordDatabaseQuery(600, false, "select");
    await service.recordCacheMetrics(0.2, 12, 2048);
    await service.recordError("manual_error", "Manual failure", "warning");

    await expect(service.getMetrics()).resolves.toMatchObject({
      databaseMetrics: {
        queryCount: 1,
        averageQueryTime: 300,
        slowQueryCount: 1,
        errorCount: 1,
      },
      cacheMetrics: {
        hitRate: 0.2,
        totalKeys: 12,
        totalSize: 2048,
      },
      errorMetrics: {
        totalErrors: 3,
        criticalErrors: 1,
        warningCount: 2,
        errorsByType: {
          database_error: 1,
          cache_performance: 1,
          manual_error: 1,
        },
      },
    });
  });

  // Counters still drive degradation when the dependency answers its probe —
  // a reachable but slow database is a warning, not an outage.
  it("derives component health from probes and counters", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: {
        prepare: vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) })),
      } as never,
    });

    await service.recordApiRequest(700, 200, "/slow");
    await service.recordDatabaseQuery(600, true, "select");
    await service.recordCacheMetrics(0.2, 5, 1000);

    const health = await service.getHealthStatus();

    expect(health).toMatchObject({
      overall: "critical",
      components: {
        api: { status: "warning" },
        database: { status: "warning" },
        cache: { status: "critical" },
        // Nothing checks external, so it says so rather than claiming health.
        external: { status: "unknown" },
      },
      version: "2.0.0",
      timestamp: Date.now(),
    });
  });

  // Regression: the dashboard permanently showed "Low hit rate: 0.00%" against
  // a cache component it simultaneously called healthy. getCacheHealthStatus
  // guarded for "no cache traffic recorded"; getCacheIssues did not, and
  // nothing populates cacheMetrics because cacheMonitoringMiddleware is
  // exported and never registered, so hitRate sat at 0 and the check always
  // fired. An absent measurement is not a problem to report.
  it("reports no cache or database issues when nothing was recorded", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: {
        prepare: vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) })),
      } as never,
    });

    const health = await service.getHealthStatus();

    expect(health.components.cache.issues).toEqual([]);
    expect(health.components.database.issues).toEqual([]);
    // Status and issues have to agree — the contradiction was the symptom.
    expect(health.components.cache.status).toBe("healthy");
  });

  it("still reports a low hit rate once cache traffic exists", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: {
        prepare: vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) })),
      } as never,
    });

    await service.recordCacheMetrics(0.2, 12, 2048);
    const health = await service.getHealthStatus();

    expect(health.components.cache.issues).toEqual([
      expect.stringContaining("Low hit rate"),
    ]);
  });

  it("keeps an unknown component out of the overall roll-up", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: {
        prepare: vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) })),
      } as never,
      QR_SIGNING_KEY: VALID_QR_SIGNING_KEY,
    });

    const health = await service.getHealthStatus();

    // external is "unknown"; it must neither drag overall down nor prop it up.
    expect(health.components.external.status).toBe("unknown");
    expect(health.overall).toBe("healthy");
  });

  // The probe asks about the shared dependency, not about the caller, so its
  // cost must not scale with the number of open dashboards.
  it("reuses one dependency probe across callers inside the window", async () => {
    const { kv } = createKV();
    const prepare = vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) }));
    const service = new MonitoringService(kv, { DB: { prepare } as never });

    await service.getHealthStatus();
    await service.getHealthStatus();
    await service.getHealthStatus();

    expect(prepare).toHaveBeenCalledTimes(1);
    const probeReads = kv.get.mock.calls.filter(
      ([key]) => key === "_health_probe",
    );
    expect(probeReads).toHaveLength(1);
  });

  it("shares one probe between concurrent callers", async () => {
    const { kv } = createKV();
    const prepare = vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) }));
    const service = new MonitoringService(kv, { DB: { prepare } as never });

    await Promise.all([
      service.getHealthStatus(),
      service.getHealthStatus(),
      service.getHealthStatus(),
    ]);

    expect(prepare).toHaveBeenCalledTimes(1);
  });

  // The window has to close, or an outage would never surface.
  it("probes again once the window has passed", async () => {
    const { kv } = createKV();
    const prepare = vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) }));
    const service = new MonitoringService(kv, { DB: { prepare } as never });

    await service.getHealthStatus();
    expect(prepare).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(9_000);
    await service.getHealthStatus();
    expect(prepare).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_001);
    await service.getHealthStatus();
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  // A cached healthy probe must not outlive the outage that follows it.
  it("reports the outage on the first probe after the window", async () => {
    const { kv } = createKV();
    let healthy = true;
    const prepare = vi.fn(() => ({
      first: vi.fn(async () => {
        if (!healthy) throw new Error("D1 unreachable");
        return { ok: 1 };
      }),
    }));
    const service = new MonitoringService(kv, { DB: { prepare } as never });

    await expect(service.getHealthStatus()).resolves.toMatchObject({
      components: { database: { status: "healthy" } },
    });

    healthy = false;
    await vi.advanceTimersByTimeAsync(HEALTH_PROBE_WINDOW_MS + 1);

    await expect(service.getHealthStatus()).resolves.toMatchObject({
      overall: "critical",
      components: { database: { status: "critical" } },
    });
  });

  // Regression: getHealthStatus() used to persist the snapshot under
  // _system_health on every call. Nothing ever read that key back, and the
  // method is reachable from the public /monitoring/health endpoint, so any
  // anonymous caller could spend the account's KV write quota one request at a
  // time -- the same hole probeCache() sidesteps by reading a sentinel.
  it("never persists a health snapshot to KV", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: {
        prepare: vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) })),
      } as never,
    });

    await service.getHealthStatus();

    // Asserted per-key rather than as "no writes at all": getMetrics() runs
    // inside getHealthStatus and legitimately refreshes its own cache key once
    // per METRICS_CACHE_TTL_SECONDS. The health snapshot is the write that has
    // no reader and must stay gone. Matching on the key alone rather than on a
    // full argument list so a reintroduced write is caught whatever options it
    // passes.
    const writtenKeys = kv.put.mock.calls.map(([key]) => key);
    expect(writtenKeys).not.toContain("_system_health");
  });

  // GET /overview calls getMetrics twice concurrently -- once at the route and
  // once inside getHealthStatus -- so an uncoalesced load raced two Analytics
  // Engine queries and two writes to one KV key on every cold-cache refresh.
  it("shares one load between concurrent getMetrics callers", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await Promise.all([
      service.getMetrics(),
      service.getMetrics(),
      service.getMetrics(),
    ]);

    const metricsReads = kv.get.mock.calls.filter(
      ([key]) => key === "_system_metrics",
    );
    expect(metricsReads).toHaveLength(1);
  });

  it("shares one load between getHealthStatus and a concurrent getMetrics", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: {
        prepare: vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) })),
      } as never,
    });

    await Promise.all([service.getHealthStatus(), service.getMetrics()]);

    const metricsReads = kv.get.mock.calls.filter(
      ([key]) => key === "_system_metrics",
    );
    expect(metricsReads).toHaveLength(1);
  });

  // The coalescing window must close when the load settles. The service is a
  // module-level singleton that outlives the request, so a retained result
  // would be served stale for the life of the isolate.
  it("reloads metrics for callers that do not overlap", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await service.getMetrics();
    await service.getMetrics();

    const metricsReads = kv.get.mock.calls.filter(
      ([key]) => key === "_system_metrics",
    );
    expect(metricsReads).toHaveLength(2);
  });

  // The dashboard plotted database and cache zeroes next to real API latency,
  // presenting unmeasured groups as observed. These flags are what stops that,
  // so they have to track what actually has a data source.
  it("reports database, cache, and resource metrics as unmeasured", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    const metrics = await service.getMetrics();

    expect(metrics.measured).toMatchObject({
      database: false,
      cache: false,
      resources: false,
    });
    // And the zeroes they carry are still zeroes — the flag is the only thing
    // distinguishing "not measured" from "measured as zero".
    expect(metrics.databaseMetrics.queryCount).toBe(0);
    expect(metrics.cacheMetrics.hitRate).toBe(0);
  });

  it("marks api as measured only once the aggregate comes back", async () => {
    const { kv } = createKV();

    // No Analytics Engine credentials -> no aggregate -> api stays unmeasured.
    const withoutAe = await new MonitoringService(kv).getMetrics();
    expect(withoutAe.measured.api).toBe(false);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: [{ totalRequests: "10", p95ResponseTime: "40" }],
        }),
      ),
    );
    const withAe = await new MonitoringService(createKV().kv, {
      CLOUDFLARE_ACCOUNT_ID: "acct",
      CLOUDFLARE_API_TOKEN: "token",
      ANALYTICS_DATASET: "ds",
    }).getMetrics();

    expect(withAe.measured.api).toBe(true);
    expect(withAe.apiMetrics.totalRequests).toBe(10);
  });

  function healthyDb() {
    return {
      prepare: vi.fn(() => ({ first: vi.fn(async () => ({ ok: 1 })) })),
    } as never;
  }

  it("reports healthy when both dependencies answer their probes", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: healthyDb(),
      QR_SIGNING_KEY: VALID_QR_SIGNING_KEY,
    });

    const healthy = await service.getHealthStatus();
    expect(healthy).toMatchObject({
      overall: "healthy",
      components: {
        api: { status: "healthy", issues: [] },
        database: { status: "healthy", issues: [] },
        // No cache traffic recorded, so there is nothing to report. This
        // previously asserted issues: ["Low hit rate: 0.00%"] — the assertion
        // was written around the bug rather than against the intent, and
        // pinned a component that claimed to be healthy while listing a
        // problem.
        cache: { status: "healthy", issues: [] },
      },
    });
  });

  // The reason for probing at all. Health used to be derived from in-process
  // counters, so an isolate that had served no traffic reported perfect health
  // no matter what state D1 was in — the endpoint could not report an outage.
  it("reports critical when the database probe fails", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      DB: {
        prepare: vi.fn(() => ({
          first: vi.fn(async () => {
            throw new Error("D1_ERROR: unreachable");
          }),
        })),
      } as never,
    });

    const status = await service.getHealthStatus();

    expect(status.overall).toBe("critical");
    expect(status.components.database).toMatchObject({ status: "critical" });
    expect(status.components.database.issues?.[0]).toContain("unreachable");
  });

  it("reports critical when no database binding is configured", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    const status = await service.getHealthStatus();

    expect(status.components.database.status).toBe("critical");
  });

  function aggregateService(
    row: Record<string, string>,
    kv = createKV().kv,
  ): MonitoringService {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [row] })),
    );
    return new MonitoringService(kv, {
      DB: healthyDb(),
      QR_SIGNING_KEY: VALID_QR_SIGNING_KEY,
      CLOUDFLARE_ACCOUNT_ID: "acct",
      CLOUDFLARE_API_TOKEN: "token",
      ANALYTICS_DATASET: "ds",
    });
  }

  // The status used to read per-isolate counters while the payload showed the
  // aggregate, so production reported errorRate 0.39 next to "healthy".
  it("derives API status from the aggregate it reports", async () => {
    const degraded = await aggregateService({
      totalRequests: "100",
      errorCount: "50",
      criticalErrorCount: "20",
      averageResponseTime: "600",
    }).getHealthStatus();

    expect(degraded.overall).toBe("critical");
    expect(degraded.components.api).toMatchObject({
      status: "critical",
      errorRate: 0.2,
      issues: ["High error rate: 20.00%", "Slow response time: 600.00ms"],
    });
  });

  it("warns between the warning and critical error rates", async () => {
    const status = await aggregateService({
      totalRequests: "100",
      errorCount: "7",
      criticalErrorCount: "7",
    }).getHealthStatus();

    expect(status.components.api.status).toBe("warning");
  });

  // A scanner collecting 401s and 404s is not an outage.
  it("does not count client errors as API failures", async () => {
    const status = await aggregateService({
      totalRequests: "100",
      errorCount: "92",
      criticalErrorCount: "0",
    }).getHealthStatus();

    expect(status.overall).toBe("healthy");
    expect(status.components.api).toMatchObject({ errorRate: 0, issues: [] });
  });

  // One 5xx in a quiet hour is a large percentage and no evidence of an outage.
  it("ignores the rate until there are enough server errors", async () => {
    const status = await aggregateService({
      totalRequests: "10",
      errorCount: "4",
      criticalErrorCount: "4",
    }).getHealthStatus();

    expect(status.components.api).toMatchObject({
      status: "healthy",
      errorRate: 0.4,
      issues: [],
    });
  });

  it("creates, updates, loads, and deletes alert rules", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);
    vi.spyOn(Math, "random").mockReturnValue(0.123456789);

    const id = await service.createAlertRule({
      name: "Slow requests",
      condition: "apiMetrics.averageResponseTime > 500",
      metric: "apiMetrics.averageResponseTime",
      operator: ">",
      threshold: 500,
      duration: 60,
      config: { type: "slack", severity: "warning", enabled: true },
    });

    expect(id).toMatch(/^alert_1780790400000_/);
    await expect(service.getAlertRules()).resolves.toMatchObject([
      { id, triggerCount: 0, isActive: true },
    ]);

    await expect(
      service.updateAlertRule(id, { threshold: 1000 }),
    ).resolves.toBe(true);
    // The update has to reach the stored list, not just report success.
    await expect(service.getAlertRules()).resolves.toMatchObject([
      { id, threshold: 1000, name: "Slow requests" },
    ]);
    await expect(service.deleteAlertRule("missing")).resolves.toBe(false);
    await expect(service.deleteAlertRule(id)).resolves.toBe(true);
    await expect(service.getAlertRules()).resolves.toEqual([]);
  });

  it("returns false when updating an unknown alert rule", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await expect(
      service.updateAlertRule("missing", { threshold: 10 }),
    ).resolves.toBe(false);
  });

  it("triggers enabled alert rules and stores recent alerts", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      ALERT_WEBHOOK_ALLOWED_HOSTS: "alerts.example.test",
    });
    const id = await service.createAlertRule({
      name: "Critical errors",
      condition: "errorMetrics.criticalErrors >= 1",
      metric: "errorMetrics.criticalErrors",
      operator: ">=",
      threshold: 1,
      duration: 60,
      config: {
        type: "webhook",
        severity: "critical",
        enabled: true,
        webhookUrl: "https://alerts.example.test/hook",
      },
    });

    await service.recordError("fatal_error", "Fatal failure", "fatal");

    const rules = await service.getAlertRules();
    expect(rules.find((rule) => rule.id === id)).toMatchObject({
      triggerCount: 1,
      lastTriggered: Date.now(),
    });
    await expect(service.getRecentAlerts()).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Critical errors",
          severity: "critical",
          type: "webhook",
        }),
        expect.objectContaining({
          title: "FATAL: fatal_error",
          severity: "fatal",
          type: "slack",
        }),
      ]),
    );
    expect(fetch).toHaveBeenCalledWith(
      "https://alerts.example.test/hook",
      expect.objectContaining({ method: "POST" }),
    );
  });

  // webhookUrl 住在警報規則裡，是資料不是部署設定：能寫規則的人就等於能指定
  // 平台要主動打去哪裡，而 payload 帶的是全平台的 metrics。所以送出前擋兩層
  // ——只走 https、主機要在 ALERT_WEBHOOK_ALLOWED_HOSTS 內；清單沒設定就
  // 一律不送（fail closed）。
  it.each<[string, string | undefined, string]>([
    [
      "no allowlist is configured",
      undefined,
      "https://alerts.example.test/hook",
    ],
    [
      "the host is not on the allowlist",
      "alerts.example.test",
      "https://attacker.example.test/collect",
    ],
    [
      "the URL is not https",
      "attacker.example.test",
      "http://attacker.example.test/collect",
    ],
  ])(
    "does not send a webhook alert when %s",
    async (_label, allowedHosts, webhookUrl) => {
      const { kv } = createKV();
      const service = new MonitoringService(
        kv,
        allowedHosts ? { ALERT_WEBHOOK_ALLOWED_HOSTS: allowedHosts } : {},
      );
      await service.createAlertRule({
        name: "Critical errors",
        condition: "errorMetrics.criticalErrors >= 1",
        metric: "errorMetrics.criticalErrors",
        operator: ">=",
        threshold: 1,
        duration: 60,
        config: {
          type: "webhook",
          severity: "critical",
          enabled: true,
          webhookUrl,
        },
      });

      await service.recordError("fatal_error", "Fatal failure", "fatal");

      expect(fetch).not.toHaveBeenCalled();
      // 擋的是出站請求，本地紀錄照留 —— 管理員仍看得到警報觸發過。
      await expect(service.getRecentAlerts()).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ title: "Critical errors" }),
        ]),
      );
    },
  );

  // 規則裡的 type 同樣是攻擊者寫的資料。允許清單一度只掛在 webhook 那一支，
  // 於是把 type 改成 "slack" 就整條繞過去 —— 同一個 webhookUrl、同一份全平台
  // metrics，只是換個字串就送得出去。兩個出口現在共用同一道門。
  it.each<[string, string | undefined, string]>([
    [
      "no allowlist is configured",
      undefined,
      "https://alerts.example.test/hook",
    ],
    [
      "the host is not on the allowlist",
      "alerts.example.test",
      "https://attacker.example.test/collect",
    ],
    [
      "the URL is not https",
      "attacker.example.test",
      "http://attacker.example.test/collect",
    ],
  ])(
    "does not send a slack-type alert when %s",
    async (_label, allowedHosts, webhookUrl) => {
      const { kv } = createKV();
      const service = new MonitoringService(
        kv,
        allowedHosts ? { ALERT_WEBHOOK_ALLOWED_HOSTS: allowedHosts } : {},
      );
      await service.createAlertRule({
        name: "Critical errors",
        condition: "errorMetrics.criticalErrors >= 1",
        metric: "errorMetrics.criticalErrors",
        operator: ">=",
        threshold: 1,
        duration: 60,
        config: {
          type: "slack",
          severity: "critical",
          enabled: true,
          webhookUrl,
        },
      });

      await service.recordError("fatal_error", "Fatal failure", "fatal");

      expect(fetch).not.toHaveBeenCalled();
      await expect(service.getRecentAlerts()).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ title: "Critical errors" }),
        ]),
      );
    },
  );

  it("sends a slack-type alert to an allowlisted host", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      ALERT_WEBHOOK_ALLOWED_HOSTS: "alerts.example.test",
    });
    await service.createAlertRule({
      name: "Critical errors",
      condition: "errorMetrics.criticalErrors >= 1",
      metric: "errorMetrics.criticalErrors",
      operator: ">=",
      threshold: 1,
      duration: 60,
      config: {
        type: "slack",
        severity: "critical",
        enabled: true,
        webhookUrl: "https://alerts.example.test/hook",
      },
    });

    await service.recordError("fatal_error", "Fatal failure", "fatal");

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      "https://alerts.example.test/hook",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    );
  });

  // 部署設定的 SLACK_WEBHOOK_URL 是另一回事：/alerts/test 在呼叫者沒給網址時
  // 會把它填進規則，所以它會走同一條送出路徑。它由 wrangler secret 決定、規則
  // 寫不到，因此免受允許清單約束 —— 收緊出站不能順手把線上的 Slack 通知關掉。
  it("sends to the deployment-configured Slack webhook without an allowlist", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      SLACK_WEBHOOK_URL: "https://hooks.example.test/slack",
    });
    await service.createAlertRule({
      name: "Critical errors",
      condition: "errorMetrics.criticalErrors >= 1",
      metric: "errorMetrics.criticalErrors",
      operator: ">=",
      threshold: 1,
      duration: 60,
      config: {
        type: "slack",
        severity: "critical",
        enabled: true,
        webhookUrl: "https://hooks.example.test/slack",
      },
    });

    await service.recordError("fatal_error", "Fatal failure", "fatal");

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      "https://hooks.example.test/slack",
      expect.objectContaining({ method: "POST" }),
    );
  });

  // 信任的是那一個位址，不是它的主機名。否則拿到 SLACK_WEBHOOK_URL 的主機就
  // 等於拿到一張通行證，攻擊者換個路徑照樣送得出去。
  it("does not trust another URL that merely shares the configured Slack host", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv, {
      SLACK_WEBHOOK_URL: "https://hooks.example.test/slack",
    });
    await service.createAlertRule({
      name: "Critical errors",
      condition: "errorMetrics.criticalErrors >= 1",
      metric: "errorMetrics.criticalErrors",
      operator: ">=",
      threshold: 1,
      duration: 60,
      config: {
        type: "slack",
        severity: "critical",
        enabled: true,
        webhookUrl: "https://hooks.example.test/collect",
      },
    });

    await service.recordError("fatal_error", "Fatal failure", "fatal");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("evaluates alert operators and skips inactive, disabled, and cooling rules", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await service.createAlertRule({
      name: "Less than threshold",
      condition: "errorMetrics.totalErrors < 5",
      metric: "errorMetrics.totalErrors",
      operator: "<",
      threshold: 5,
      duration: 60,
      config: { type: "slack", severity: "warning", enabled: true },
    });
    await service.createAlertRule({
      name: "At most threshold",
      condition: "errorMetrics.totalErrors <= 1",
      metric: "errorMetrics.totalErrors",
      operator: "<=",
      threshold: 1,
      duration: 60,
      config: { type: "slack", severity: "warning", enabled: true },
    });
    const equalityId = await service.createAlertRule({
      name: "Equals threshold",
      condition: "errorMetrics.totalErrors = 1",
      metric: "errorMetrics.totalErrors",
      operator: "=",
      threshold: 1,
      duration: 60,
      config: { type: "slack", severity: "warning", enabled: true },
    });
    const inactiveId = await service.createAlertRule({
      name: "Inactive rule",
      condition: "errorMetrics.totalErrors >= 1",
      metric: "errorMetrics.totalErrors",
      operator: ">=",
      threshold: 1,
      duration: 60,
      config: { type: "slack", severity: "warning", enabled: true },
    });
    await service.createAlertRule({
      name: "Disabled rule",
      condition: "errorMetrics.totalErrors >= 1",
      metric: "errorMetrics.totalErrors",
      operator: ">=",
      threshold: 1,
      duration: 60,
      config: { type: "slack", severity: "warning", enabled: false },
    });
    await service.createAlertRule({
      name: "Unknown operator",
      condition: "errorMetrics.totalErrors != 2",
      metric: "errorMetrics.totalErrors",
      operator: "!=" as never,
      threshold: 2,
      duration: 60,
      config: { type: "slack", severity: "warning", enabled: true },
    });
    await service.updateAlertRule(inactiveId, { isActive: false });

    await service.recordError("first", "First", "info");
    await service.recordError("second", "Second", "info");

    const alerts = await service.getRecentAlerts();
    expect(alerts.map((alert) => alert.title)).toEqual(
      expect.arrayContaining([
        "Less than threshold",
        "At most threshold",
        "Equals threshold",
      ]),
    );
    // Checked one by one: a negated arrayContaining of all three would pass
    // as soon as any single one of them was missing.
    const titles = alerts.map((alert) => alert.title);
    expect(titles).not.toContain("Inactive rule");
    expect(titles).not.toContain("Disabled rule");
    expect(titles).not.toContain("Unknown operator");

    const rules = await service.getAlertRules();
    expect(rules.find((rule) => rule.id === equalityId)).toMatchObject({
      triggerCount: 1,
    });
  });

  it("filters recent alerts and resets metrics", async () => {
    const { kv } = createKV();
    const service = new MonitoringService(kv);

    await service.recordError("old", "Old alert", "critical");
    vi.advanceTimersByTime(1000);
    const since = Date.now() - 1;
    await service.recordError("new", "New alert", "critical");

    const filtered = await service.getRecentAlerts(since);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toMatchObject({ title: "CRITICAL: new" });

    await service.resetMetrics();
    await expect(service.getMetrics()).resolves.toMatchObject({
      apiMetrics: { totalRequests: 0 },
      errorMetrics: { totalErrors: 0 },
    });
  });

  it("records uptime probe evidence and alerts on failed checks", async () => {
    const { kv, values } = createKV();
    const service = new MonitoringService(kv);

    await service.recordUptimeCheck({
      name: "public_health",
      url: "https://api.makanmasak.com/api/v1/system/health",
      ok: false,
      statusCode: 503,
      responseTime: 1250,
    });

    expect(
      JSON.parse(values.get("_uptime_probe:public_health") ?? "{}"),
    ).toMatchObject({
      name: "public_health",
      url: "https://api.makanmasak.com/api/v1/system/health",
      ok: false,
      statusCode: 503,
      responseTime: 1250,
      checkedAt: Date.now(),
    });
    await expect(service.getMetrics()).resolves.toMatchObject({
      apiMetrics: {
        totalRequests: 1,
        averageResponseTime: 1250,
        slowRequestCount: 1,
      },
      errorMetrics: {
        totalErrors: 1,
        criticalErrors: 1,
        errorsByType: { uptime_check_failed: 1 },
      },
    });
    // 網域留著（看得出探的是哪一支），路徑洗掉。
    await expect(service.getRecentAlerts()).resolves.toEqual([
      expect.objectContaining({
        title: "CRITICAL: uptime_check_failed",
        message:
          "Uptime probe public_health failed with status 503 for https://api.makanmasak.com/[redacted-path]",
        severity: "critical",
      }),
    ]);
  });

  it("falls back safely when saved metrics and alerts are invalid", async () => {
    const { kv, values } = createKV();
    const service = new MonitoringService(kv);
    values.set("_system_metrics", "{bad-json");
    values.set("_recent_alerts", "{bad-json");

    await expect(service.getMetrics()).resolves.toMatchObject({
      apiMetrics: { totalRequests: 0 },
    });
    await expect(service.getRecentAlerts()).resolves.toEqual([]);
  });

  it("falls back safely when saved alert rules are invalid or absent", async () => {
    const { kv, values } = createKV();
    const service = new MonitoringService(kv);

    await expect(service.getAlertRules()).resolves.toEqual([]);

    values.set("_alert_rules", "{bad-json");
    await expect(service.getAlertRules()).resolves.toEqual([]);
  });

  it("reports missing QR signing key as a critical configuration issue", async () => {
    const { kv } = createKV();
    const db = {
      prepare: vi.fn(() => ({
        first: vi.fn(async () => ({ ok: 1 })),
      })),
    } as unknown as D1Database;
    const service = new MonitoringService(kv, { DB: db });

    const health = await service.getHealthStatus();

    expect(health.overall).toBe("critical");
    expect(health.components.config.status).toBe("critical");
    expect(health.components.config.issues).toContain(
      "QR_SIGNING_KEY must be set and at least 32 characters",
    );
    expect(health.components.database.status).toBe("healthy");
    expect(health.components.cache.status).toBe("healthy");
  });

  it("exposes default rules and singleton factory behavior", () => {
    // Two, not three: the "Low Cache Hit Rate" rule was removed because
    // cacheMetrics has no data source, so its condition could never be false.
    expect(DEFAULT_ALERT_RULES).toHaveLength(2);
    // Every remaining rule must target a group that is actually measured.
    for (const rule of DEFAULT_ALERT_RULES) {
      expect(rule.metric).toMatch(/^apiMetrics\./);
    }

    const first = createMonitoringService(createKV().kv);
    const second = createMonitoringService(createKV().kv);

    expect(second).toBe(first);
  });
});
