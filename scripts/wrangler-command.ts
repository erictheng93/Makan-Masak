import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

// Resolve locally first so a missing workspace dependency fails closed.
export function wranglerCommand(args: string[]): [string, string[]] {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve("wrangler/package.json");
  if (process.platform === "win32") {
    // .cmd needs cmd.exe. Only pass simple CLI tokens through the shell.
    // For SQL and paths, launch the same locked bin with literal arguments.
    if (args.every((arg) => /^[a-zA-Z0-9_:.-]+$/.test(arg))) {
      return ["cmd.exe", ["/d", "/c", "pnpm.cmd", "exec", "wrangler", ...args]];
    }
    const bin = resolve(dirname(manifest), require(manifest).bin.wrangler);
    return [process.execPath, [bin, ...args]];
  }
  return ["pnpm", ["exec", "wrangler", ...args]];
}
