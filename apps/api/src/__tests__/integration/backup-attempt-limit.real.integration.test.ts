import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { BackupValidationService } from "../../features/backup/services/BackupValidationService";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";

let app: RealIntegrationTestApp;

beforeAll(async () => {
  app = await createRealIntegrationTestApp();
});

afterAll(async () => {
  await app?.dispose();
});

it("counts ten attempts within the restaurant's last hour across timestamp formats", async () => {
  const seed = buildSeedHelpers(app.testDb);
  const { id } = await seed.restaurant();
  const other = await seed.restaurant();
  const now = Date.now();
  const cutoff = now - 3_600_000;
  const attempt = (
    restaurant: string,
    ms: number | null,
    legacy: number | null = null,
  ) =>
    app.env.DB.prepare(
      `INSERT INTO backup_records
       (id, restaurant_id, name, backup_type, status, started_at_ms, started_at, created_by)
       VALUES (?, ?, 'attempt', 'full', 'failed', ?, ?, 'system')`,
    ).bind(
      crypto.randomUUID(),
      restaurant,
      ms,
      legacy === null ? null : new Date(legacy).toISOString(),
    );

  await app.env.DB.batch([
    ...Array.from({ length: 9 }, () => attempt(id, now)),
    attempt(id, cutoff),
    attempt(id, null, cutoff - 1),
    attempt(id, cutoff - 1, now),
    attempt(other.id, now),
  ]);

  const service = new BackupValidationService(app.env.DB);
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    await expect(service.checkBackupLimits(id)).resolves.toBeUndefined();
    await attempt(id, null, cutoff + 1).run();
    await expect(service.checkBackupLimits(id)).rejects.toThrow(
      "Too many backup attempts in the last hour",
    );
  } finally {
    clock.mockRestore();
  }
});
