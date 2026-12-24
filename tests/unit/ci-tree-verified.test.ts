import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(
  new URL("../../scripts/ci-tree-verified.sh", import.meta.url),
);

// The script only ever runs on the Linux runner; the stubs need a POSIX PATH.
describe.skipIf(process.platform === "win32")("ci-tree-verified.sh", () => {
  let dir: string;
  let repo: string;
  let before: string;

  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd: repo, encoding: "utf8", stdio: "pipe" },
    ).trim();

  const commit = (file: string) => {
    writeFileSync(path.join(repo, file), file);
    git("add", file);
    git("commit", "-m", file);
    return git("rev-parse", "HEAD");
  };

  const stub = (name: string, body: string) => {
    const file = path.join(dir, name);
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(file, 0o755);
  };

  const run = (sha: string, ghBody = "echo 1") => {
    stub("gh", `echo "$@" >> "${dir}/gh.log"\n${ghBody}`);
    return execFileSync("bash", [script, before, sha], {
      cwd: repo,
      encoding: "utf8",
      stdio: "pipe",
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_REPOSITORY: "o/r",
      },
    }).trim();
  };

  beforeEach(() => {
    // A git hook exports GIT_DIR, which would redirect these commands.
    for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"])
      delete process.env[key];
    dir = mkdtempSync(path.join(tmpdir(), "tree-verified-"));
    repo = path.join(dir, "repo");
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    // macOS ships no `timeout`.
    stub("timeout", 'shift\nexec "$@"');
    before = commit("base");
    git("checkout", "-q", "-b", "pr");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const merge = () => {
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "merge", "pr");
    return git("rev-parse", "HEAD");
  };

  it("accepts an up-to-date PR merge whose head passed", () => {
    const head = commit("feature");
    expect(run(merge())).toBe("true");
    const call = readFileSync(path.join(dir, "gh.log"), "utf8");
    expect(call).toContain(`head_sha=${head}`);
    expect(call).toContain("event=pull_request");
    expect(call).toContain("status=success");
  });

  it.each([
    ["no successful run", "echo 0"],
    ["a failed API call", "exit 1"],
    ["an unexpected answer", "echo null"],
  ])("rejects on %s", (_name, ghBody) => {
    commit("feature");
    expect(run(merge(), ghBody)).toBe("false");
  });

  it("rejects a merge of a PR that was behind main", () => {
    commit("feature");
    git("checkout", "-q", "main");
    before = commit("other");
    expect(run(merge())).toBe("false");
  });

  it("rejects a merge commit that carries extra changes", () => {
    commit("feature");
    merge();
    writeFileSync(path.join(repo, "extra"), "extra");
    git("add", "extra");
    git("commit", "-q", "--amend", "--no-edit");
    expect(run(git("rev-parse", "HEAD"))).toBe("false");
  });

  it("rejects a direct push and an all-zero before", () => {
    expect(run(commit("direct"))).toBe("false");
    const merged = merge();
    before = "0".repeat(40);
    expect(run(merged)).toBe("false");
  });
});
