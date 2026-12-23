#!/usr/bin/env node
/**
 * `deploy:prod` of a Pages app (cwd is the app directory).
 *
 *   node ../../scripts/pages-deploy.cjs --project <pages-project> [--build-only] [--allow-dirty]
 *
 * 1. refuses a dirty tree for the app's build inputs (require-clean-build.cjs);
 * 2. builds the app AND its workspace dependencies with turbo from the repo
 *    root, so a fresh worktree does not fail at vue-tsc with "Cannot find
 *    module '@makanmasak/...'" (the app's own `build` script assumes the
 *    packages were already built);
 * 3. copies dist/assets to R2 when the app binds the retained-assets bucket, so
 *    files of this build are found before, and long after, it is the live one;
 * 4. uploads dist/ with the commit attached, which `pnpm deploy:status` reads.
 *
 * `--build-only` stops after step 2 (the proof that a fresh worktree builds).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { packageBin } = require("./package-bin.cjs");

const ROOT = path.resolve(__dirname, "..");
/** Apps whose deploy should be followed by the production smoke check. */
const SMOKE_APPS = new Set([
  "makanmasak-customer-app",
  "makanmasak-admin-dashboard",
  "makanmasak-kitchen-display",
]);

const RETAINED_ASSETS_BUCKET = "makanmasak-pages-assets-prod";
// `r2 bulk put` applies one content type per run and guesses none, and browsers
// refuse a script or stylesheet with the wrong one.
const CONTENT_TYPES = {
  ".js": "application/javascript",
  ".css": "text/css; charset=utf-8",
};

/** dist/assets grouped by content type, as `wrangler r2 bulk put` entries. */
function retainedAssetBatches(distDir) {
  const batches = {};
  for (const entry of fs.readdirSync(path.join(distDir, "assets"), {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const type = CONTENT_TYPES[path.extname(file)];
    if (!type)
      throw new Error(`No content type for ${file}: add it to CONTENT_TYPES`);
    const key = path.relative(distDir, file).split(path.sep).join("/");
    (batches[type] ??= []).push({ key, file });
  }
  return batches;
}

function retainAssets() {
  if (
    !fs.readFileSync("wrangler.toml", "utf8").includes(RETAINED_ASSETS_BUCKET)
  )
    return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pages-assets-"));
  process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
  const list = path.join(tmp, "entries.json");
  for (const [type, entries] of Object.entries(
    retainedAssetBatches(path.resolve("dist")),
  )) {
    fs.writeFileSync(list, JSON.stringify(entries));
    run(packageBin("wrangler", process.cwd()), [
      "r2",
      "bulk",
      "put",
      RETAINED_ASSETS_BUCKET,
      `--filename=${list}`,
      `--content-type=${type}`,
      "--remote",
      "--force",
    ]);
  }
}

// No shell: on Windows it split --commit-message=<subject> into stray words.
const run = ([cmd, lead], args, opts = {}) => {
  const r = spawnSync(cmd, [...lead, ...args], { stdio: "inherit", ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

function main() {
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--project");
  const project = i === -1 ? undefined : argv[i + 1];
  if (!project) {
    console.error(
      "Usage: node ../../scripts/pages-deploy.cjs --project <name> [--build-only] [--allow-dirty]",
    );
    process.exit(2);
  }
  const allowDirty = argv.includes("--allow-dirty");
  const pkgName = JSON.parse(fs.readFileSync("package.json", "utf8")).name;

  run(
    [process.execPath, []],
    [
      path.join(__dirname, "require-clean-build.cjs"),
      ...argv.filter((a) => a === "--allow-dirty"),
    ],
  );
  run(packageBin("turbo", ROOT), ["run", "build", `--filter=${pkgName}...`], {
    cwd: ROOT,
  });
  if (argv.includes("--build-only")) return;

  const git = (...a) =>
    execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
  const sha = git("rev-parse", "--short=12", "HEAD");
  const subject = git("log", "-1", "--format=%s").slice(0, 100);
  // Before the deploy: the live build's Function already finds the new files
  // while the edge switches over.
  retainAssets();
  run(packageBin("wrangler", process.cwd()), [
    "pages",
    "deploy",
    "dist",
    `--project-name=${project}`,
    "--branch=main",
    `--commit-hash=${sha}`,
    `--commit-message=${subject}`,
    ...(allowDirty ? ["--commit-dirty=true"] : []),
  ]);
  if (SMOKE_APPS.has(pkgName))
    console.log("\n→ Now run: pnpm smoke:order-flow");
}

if (require.main === module) main();
module.exports = { retainedAssetBatches };
