import { AlertService } from "../services/AlertService";
import type { Env } from "../types/env";

// One prefix per database in .github/workflows/production-d1-archive.yml.
const ARCHIVE_PREFIXES = ["platform-d1/", "management-d1/"];
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Sends an alert when a production database has no archive from the last 24
 * hours. It looks at the bucket rather than the workflow, so a run that never
 * started is caught as well as a failed one.
 */
export async function alertOnMissingArchives(
  env: Env,
  now = Date.now(),
): Promise<void> {
  const cutoff = now - MAX_AGE_MS;
  // Keys start with their UTC date, so this skips the older archives.
  const cutoffDate = new Date(cutoff).toISOString().slice(0, 10);

  const stale: string[] = [];
  for (const prefix of ARCHIVE_PREFIXES) {
    const { objects } = await env.BACKUP_STORAGE.list({
      prefix,
      startAfter: `${prefix}${cutoffDate}`,
    });
    const isFresh = objects.some(
      ({ size, uploaded }) => size > 0 && uploaded.getTime() >= cutoff,
    );
    if (!isFresh) stale.push(prefix);
  }

  if (stale.length > 0) {
    const message = `No D1 archive in the last 24 hours for: ${stale.join(", ")}. Check the "Daily production D1 archive" workflow on GitHub.`;
    console.error(`[Cron] ${message}`);
    await new AlertService(env).sendAlert({
      title: "D1 備份缺漏",
      message,
      severity: "error",
    });
  }
}
