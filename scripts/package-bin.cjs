/**
 * Command line for a workspace package's bin, run with this Node directly.
 *
 * The deploy scripts used to spawn `pnpm exec <tool>`. On Windows that needs
 * a shell (pnpm is pnpm.cmd), and Node joins arguments for cmd.exe without
 * quoting, so a `--message "<sha> <subject>"` split into stray words and
 * wrangler refused to run. Without the shell it fails with `spawn pnpm
 * ENOENT`. Running the package's own JS entry needs neither.
 */
const fs = require("fs");
const path = require("path");

/** @returns {[string, string[]]} command and leading args for spawn */
function packageBin(pkg, fromDir, binName = pkg) {
  // Walk up by hand: wrangler's `exports` hides both package.json and bin/.
  for (let dir = path.resolve(fromDir); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, "node_modules", pkg, "package.json");
    if (fs.existsSync(manifest)) {
      const { bin } = JSON.parse(fs.readFileSync(manifest, "utf8"));
      const rel = typeof bin === "string" ? bin : bin?.[binName];
      if (!rel) throw new Error(`${pkg} declares no "${binName}" bin`);
      return [process.execPath, [path.join(path.dirname(manifest), rel)]];
    }
    if (path.dirname(dir) === dir) {
      throw new Error(`${pkg} is not installed above ${fromDir}`);
    }
  }
}

module.exports = { packageBin };
