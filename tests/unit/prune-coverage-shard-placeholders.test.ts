import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { partition } from "../../vitest.shard.config";

const require = createRequire(import.meta.url);
const { prunePlaceholders, assertCoverageShape, unitTimings } =
  require("../../scripts/prune-coverage-shard-placeholders.cjs") as {
    prunePlaceholders: (coverages: Array<Record<string, unknown>>) => number;
    assertCoverageShape: (coverage: unknown, label: string) => void;
    unitTimings: (blobs: unknown[]) => Record<string, number>;
  };

function buildFile(hits: number[]) {
  return {
    data: { s: Object.fromEntries(hits.map((n, i) => [String(i), n])) },
  };
}

describe("prune-coverage-shard-placeholders", () => {
  it("includes collection and environment costs in the next run's weights", () => {
    const file = {
      filepath: "tests/unit/example.ts",
      prepareDuration: 10,
      environmentLoad: 20,
      setupDuration: 30,
      collectDuration: 40,
      result: { duration: 150 },
    };
    expect(unitTimings([["4", [file]]])).toEqual({
      "tests/unit/example.ts": 250,
    });
  });

  it("partitions once per spec regardless of discovery order and stale timings", () => {
    const files = ["a", "b", "c", "d", "e", "f"].map((id) => ({
      taskId: id,
      moduleId: id,
    }));
    const weights = { a: 2000, b: 1000, removed: 5000 };
    const parts = partition(files, 2, weights);
    expect(parts).toEqual(partition([...files].reverse(), 2, weights));
    expect(parts.map((p) => p.load)).toEqual([2500, 2500]);
    expect(parts.flatMap((p) => p.files.map((f) => f.taskId)).sort()).toEqual(
      files.map((f) => f.taskId),
    );
  });

  it("drops zero-hit placeholders where another shard executed the file", () => {
    const a = { "x.vue": buildFile([0, 0, 0]) };
    const b = { "x.vue": buildFile([1, 0]) };
    const c = { "x.vue": buildFile([0, 0, 0]) };

    expect(prunePlaceholders([a, b, c])).toBe(2);
    expect(a).toEqual({});
    expect(c).toEqual({});
    expect(b["x.vue"]).toBeDefined();
  });

  it("keeps every shard that executed the file", () => {
    const a = { "y.ts": buildFile([1, 0]) };
    const b = { "y.ts": buildFile([0, 2]) };

    expect(prunePlaceholders([a, b])).toBe(0);
    expect(Object.keys(a)).toEqual(["y.ts"]);
    expect(Object.keys(b)).toEqual(["y.ts"]);
  });

  it("keeps one placeholder for a file no shard loaded, so it still counts as uncovered", () => {
    const a = { "z.ts": buildFile([0]) };
    const b = { "z.ts": buildFile([0]) };

    expect(prunePlaceholders([a, b])).toBe(1);
    expect(Object.keys(a)).toEqual(["z.ts"]);
    expect(b).toEqual({});
  });

  it("accepts the 4.1.x blob coverage shape", () => {
    expect(() =>
      assertCoverageShape({ "/repo/x.ts": buildFile([1]) }, "blob-1-4.json"),
    ).not.toThrow();
  });

  it("fails loudly with an upgrade hint when the blob layout moves", () => {
    for (const moved of [undefined, [], {}, { "0": "not coverage" }]) {
      expect(() => assertCoverageShape(moved, "blob-1-4.json")).toThrow(
        /blob format may have changed/,
      );
    }
  });
});
