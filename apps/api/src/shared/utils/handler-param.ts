import type { Context } from "hono";
import { matchedRoutes } from "hono/route";
import { METHOD_NAME_ALL } from "hono/router";

/**
 * Path parameter of the route that handles this request, for middleware
 * mounted on a wildcard.
 *
 * Hono 5 restores a middleware's own route once `next()` returns, so
 * `c.req.param("id")` in a `use("*")` middleware is undefined both before and
 * after the handler. Hono 4 leaked the handler's parameters into the code after
 * `next()`, and cache invalidation relied on that.
 *
 * `use()` registers under ALL, so the first match with a real method is the
 * handler (or a middleware registered on the handler's own path).
 */
export function handlerParam(c: Context, name: string): string | undefined {
  const index = matchedRoutes(c).findIndex(
    (route) => route.method !== METHOD_NAME_ALL,
  );
  if (index === -1) return c.req.param(name);

  const ownIndex = c.req.routeIndex;
  c.req.routeIndex = index;
  try {
    return c.req.param(name);
  } finally {
    c.req.routeIndex = ownIndex;
  }
}
