import path from "node:path";
import { BaseSequencer, type TestSpecification } from "vitest/node";

// Longest processing time first. Every runner must get the SAME history
// and resolve ties independently of filesystem discovery order.
export function partition<T extends { moduleId: string; taskId: string }>(
  files: T[],
  count: number,
  timings: Record<string, number>,
) {
  const buckets = Array.from({ length: count }, () => ({
    load: 0,
    files: [] as T[],
  }));
  const weighted = files.map((file) => {
    const key = path
      .relative(process.cwd(), file.moduleId)
      .split(path.sep)
      .join("/");
    // Estimate new files like a typical short suite, including worker setup.
    return { file, weight: timings[key] ?? 500 };
  });
  weighted.sort(
    (a, b) => b.weight - a.weight || a.file.taskId.localeCompare(b.file.taskId),
  );
  for (const { file, weight } of weighted) {
    const target = buckets.reduce((a, b) => (a.load <= b.load ? a : b));
    target.files.push(file);
    target.load += weight;
  }
  return buckets;
}

export class TimedSequencer extends BaseSequencer {
  async shard(files: TestSpecification[]) {
    const shard = this.ctx.config.shard;
    const history = process.env.CI_UNIT_TIMINGS;
    if (!shard || !history) return super.shard(files);
    return partition(files, shard.count, JSON.parse(history))[shard.index - 1]
      .files;
  }
}
