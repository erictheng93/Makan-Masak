import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";

const { retainedAssetBatches } = createRequire(import.meta.url)(
  "../../scripts/pages-deploy.cjs",
) as {
  retainedAssetBatches(
    distDir: string,
  ): Record<string, { key: string; file: string }[]>;
};

const repoRoot = fileURLToPath(new URL("../..", import.meta.url)).slice(0, -1);

const pagesApps = [
  "apps/customer-app",
  "apps/admin-dashboard",
  "apps/kitchen-display",
  "apps/management-portal",
  "apps/onboarding-app",
] as const;

const appsRetainingAssets = [
  "apps/customer-app",
  "apps/admin-dashboard",
  "apps/kitchen-display",
] as const;

interface RetainedObject {
  body: string;
  writeHttpMetadata(headers: Headers): void;
}

interface PagesAssetFunctionContext {
  request: Request;
  env: {
    ASSETS: { fetch(request: Request): Promise<Response> };
    RETAINED_ASSETS?: { get(key: string): Promise<RetainedObject | null> };
  };
}

type PagesAssetFunction = (
  context: PagesAssetFunctionContext,
) => Promise<Response>;

async function loadAssetFunction(appPath: string): Promise<PagesAssetFunction> {
  const functionUrl = pathToFileURL(
    join(repoRoot, appPath, "functions", "assets", "[[path]].js"),
  );
  const functionModule = (await import(functionUrl.href)) as {
    onRequest: PagesAssetFunction;
  };

  return functionModule.onRequest;
}

function createAssetsBinding(response: Response) {
  return {
    fetch: async () => response,
  };
}

describe.each(pagesApps)("Pages asset guard: %s", (appPath) => {
  it("does not keep the ineffective manual routing config", () => {
    const routesPath = join(repoRoot, appPath, "public", "_routes.json");

    expect(existsSync(routesPath)).toBe(false);
  });

  it("turns an asset HTML fallback into an uncacheable 404", async () => {
    const onRequest = await loadAssetFunction(appPath);
    const request = new Request("https://example.com/assets/missing-entry.js");
    const fallback = new Response("<!doctype html><div id='app'></div>", {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=14400",
        "Content-Type": "text/html; charset=utf-8",
      },
    });

    const response = await onRequest({
      request,
      env: {
        ASSETS: createAssetsBinding(fallback),
        RETAINED_ASSETS: { get: async () => null },
      },
    });

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).toBeNull();
    expect(await response.text()).toBe("");
  });

  it("preserves a real asset response", async () => {
    const onRequest = await loadAssetFunction(appPath);
    const request = new Request("https://example.com/assets/index-abc123.js");
    const asset = new Response("console.log('loaded');", {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Type": "application/javascript",
      },
    });

    const response = await onRequest({
      request,
      env: { ASSETS: createAssetsBinding(asset) },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/javascript");
    expect(await response.text()).toBe("console.log('loaded');");
  });

  // Measured on a preview deployment: routing an asset through the Function
  // rewrote Cache-Control from Pages' own `max-age=14400` down to `max-age=0`,
  // which would revalidate every script and stylesheet on every page load. The
  // filenames carry a content hash, so the Function restates the header itself.
  it("keeps hashed assets cacheable despite the Function hop", async () => {
    const onRequest = await loadAssetFunction(appPath);
    const request = new Request("https://example.com/assets/index-abc123.js");
    const asset = new Response("console.log('loaded');", {
      status: 200,
      headers: {
        // What Pages hands back once a Function is in the path.
        "Cache-Control": "public, max-age=0, must-revalidate",
        "Content-Type": "application/javascript",
      },
    });

    const response = await onRequest({
      request,
      env: { ASSETS: createAssetsBinding(asset) },
    });

    expect(response.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(response.headers.get("Content-Type")).toBe("application/javascript");
  });

  it("adds no-store to an asset 404 returned by Pages", async () => {
    const onRequest = await loadAssetFunction(appPath);
    const request = new Request(
      "https://example.com/assets/missing-image.webp",
    );
    const notFound = new Response(null, { status: 404 });

    const response = await onRequest({
      request,
      env: {
        ASSETS: createAssetsBinding(notFound),
        RETAINED_ASSETS: { get: async () => null },
      },
    });

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("");
  });
});

describe.each(appsRetainingAssets)("Retained assets: %s", (appPath) => {
  const request = new Request("https://example.com/assets/css/old-abc123.css");
  const missing = () =>
    createAssetsBinding(new Response(null, { status: 404 }));

  it("serves another build's file from R2, cacheable and typed", async () => {
    const onRequest = await loadAssetFunction(appPath);
    const get = vi.fn(async () => ({
      body: "body{}",
      writeHttpMetadata: (headers: Headers) =>
        headers.set("Content-Type", "text/css; charset=utf-8"),
    }));

    const response = await onRequest({
      request,
      env: { ASSETS: missing(), RETAINED_ASSETS: { get } },
    });

    expect(get).toHaveBeenCalledExactlyOnceWith("assets/css/old-abc123.css");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/css; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(await response.text()).toBe("body{}");
  });

  it("still answers an uncacheable 404 when R2 fails", async () => {
    const onRequest = await loadAssetFunction(appPath);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await onRequest({
      request,
      env: {
        ASSETS: missing(),
        RETAINED_ASSETS: { get: vi.fn().mockRejectedValue(new Error("down")) },
      },
    });

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("binds the bucket for preview and production", () => {
    const config = readFileSync(
      join(repoRoot, appPath, "wrangler.toml"),
      "utf8",
    );

    expect(config).toMatch(/^\[\[r2_buckets\]\]\nbinding = "RETAINED_ASSETS"/m);
    expect(config).toMatch(
      /^\[\[env\.production\.r2_buckets\]\]\nbinding = "RETAINED_ASSETS"/m,
    );
  });
});

describe("retainedAssetBatches", () => {
  it("keys files by URL path, one batch per type, and rejects unknown types", () => {
    const dist = mkdtempSync(join(tmpdir(), "pages-assets-test-"));
    try {
      mkdirSync(join(dist, "assets", "css"), { recursive: true });
      writeFileSync(join(dist, "assets", "index-a.js"), "");
      writeFileSync(join(dist, "assets", "css", "index-b.css"), "");

      const batches = retainedAssetBatches(dist);
      expect(batches["application/javascript"]).toEqual([
        { key: "assets/index-a.js", file: join(dist, "assets", "index-a.js") },
      ]);
      expect(batches["text/css; charset=utf-8"]).toEqual([
        {
          key: "assets/css/index-b.css",
          file: join(dist, "assets", "css", "index-b.css"),
        },
      ]);

      writeFileSync(join(dist, "assets", "font-c.woff2"), "");
      expect(() => retainedAssetBatches(dist)).toThrow("font-c.woff2");
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
});
