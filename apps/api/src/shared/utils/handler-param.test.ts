import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { handlerParam } from "./handler-param";

function buildApp(seen: Record<string, string | undefined>) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    seen.before = handlerParam(c, "id");
    await next();
    seen.after = handlerParam(c, "id");
    seen.own = c.req.param("id" as never);
  });
  // Shadows the literal route below: its `id` would be "summary".
  app.use("/shops/:id", async (_c, next) => next());
  app.get("/shops/summary", (c) => c.text("summary"));
  app.get("/shops/:id", (c) => c.text(c.req.param("id")));

  const nested = new Hono();
  nested.put("/:id/items", (c) => c.text(c.req.param("id")));
  app.route("/menus", nested);
  return app;
}

describe("handlerParam", () => {
  it("reads the handler's parameter from a wildcard middleware", async () => {
    const seen: Record<string, string | undefined> = {};
    await buildApp(seen).request("/shops/shop-1");
    expect(seen).toEqual({ before: "shop-1", after: "shop-1", own: undefined });
  });

  it("reads through a nested router", async () => {
    const seen: Record<string, string | undefined> = {};
    await buildApp(seen).request("/menus/shop-2/items", { method: "PUT" });
    expect(seen.after).toBe("shop-2");
  });

  it("ignores parameters of middleware and later routes that also match", async () => {
    const seen: Record<string, string | undefined> = {};
    await buildApp(seen).request("/shops/summary");
    expect(seen.after).toBeUndefined();
  });

  it("is undefined when no handler matches", async () => {
    const seen: Record<string, string | undefined> = {};
    await buildApp(seen).request("/nowhere");
    expect(seen.after).toBeUndefined();
  });
});
