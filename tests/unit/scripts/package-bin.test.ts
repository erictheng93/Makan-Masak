import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { packageBin } = require("../../../scripts/package-bin.cjs") as {
  packageBin: (pkg: string, fromDir: string) => [string, string[]];
};
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

// The deploy scripts run these entries with Node directly; a shell on Windows
// split their quoted --message / --commit-message arguments.
describe("packageBin", () => {
  it.each([
    ["wrangler", "apps/api"],
    ["turbo", "."],
  ])("runs %s from its JS entry with this Node", (pkg, dir) => {
    const [command, args] = packageBin(pkg, `${ROOT}/${dir}`);

    expect(command).toBe(process.execPath);
    expect(args).toHaveLength(1);
    expect(existsSync(args[0])).toBe(true);
  });

  it("says which package is missing instead of spawning nothing", () => {
    expect(() => packageBin("no-such-package-xyz", ROOT)).toThrow(
      /no-such-package-xyz is not installed/,
    );
  });
});
