import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupStorageService } from "./BackupStorageService";
import type { BackupRecord } from "@makanmasak/shared-types";

function createR2() {
  const objects = new Map<
    string,
    { data: string; customMetadata?: Record<string, string> }
  >();

  return {
    objects,
    put: vi.fn(async (key: string, data: string, options?: R2PutOptions) => {
      objects.set(key, {
        data,
        customMetadata: options?.customMetadata,
      });
    }),
    get: vi.fn(async (key: string) => {
      const object = objects.get(key);
      return object
        ? {
            arrayBuffer: async () => object.data,
            text: vi.fn(async () => object.data),
          }
        : null;
    }),
    head: vi.fn(async (key: string) => (objects.has(key) ? { key } : null)),
    delete: vi.fn(async (key: string) => {
      objects.delete(key);
    }),
    list: vi.fn(async ({ prefix }: { prefix: string }) => ({
      objects: [...objects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, object]) => ({
          key,
          size: new Blob([object.data]).size,
        })),
    })),
  };
}

function createKv() {
  const values = new Map<
    string,
    { value: string; metadata?: Record<string, unknown> }
  >();

  return {
    values,
    put: vi.fn(
      async (key: string, value: string, options?: KVNamespacePutOptions) => {
        values.set(key, { value, metadata: options?.metadata ?? undefined });
      },
    ),
    get: vi.fn(async (key: string) => values.get(key)?.value ?? null),
    getWithMetadata: vi.fn(async (key: string) => ({
      value: values.get(key)?.value ?? null,
      metadata: values.get(key)?.metadata ?? null,
    })),
    delete: vi.fn(async (key: string) => {
      values.delete(key);
    }),
  };
}

function createService() {
  const r2 = createR2();
  const kv = createKv();
  const service = new BackupStorageService(r2 as never, kv as never);
  return { service, r2, kv };
}

function backup(overrides: Partial<BackupRecord> = {}): BackupRecord {
  return {
    id: "backup-1",
    restaurant_id: "restaurant-1",
    name: "daily-backup",
    storage_provider: "r2",
    storage_path: "backups/restaurant-1/2026-06-07/backup-1.json",
    checksum: null,
    compression_enabled: false,
    encryption_enabled: false,
    started_at: "2026-06-07T00:00:00.000Z",
    ...overrides,
  } as BackupRecord;
}

describe("BackupStorageService", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // The service logs every failure it wraps; several tests drive those on purpose.
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    errorSpy.mockRestore();
  });

  it("stores, retrieves, checks, and deletes R2 backups with metadata", async () => {
    const { service, r2 } = createService();

    const stored = await service.storeBackup(
      backup({ compression_enabled: true, encryption_enabled: true }),
      '{"orders":[]}',
      "r2",
    );

    expect(stored.storage_path).toBe(
      "backups/restaurant-1/2026-06-07/backup-1.json",
    );
    expect(stored.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(r2.put).toHaveBeenCalledWith(stored.storage_path, '{"orders":[]}', {
      customMetadata: expect.objectContaining({
        "backup-id": "backup-1",
        "restaurant-id": "restaurant-1",
        "file-size": "13",
        checksum: stored.checksum,
        "compression-enabled": "true",
        "encryption-enabled": "true",
      }),
    });

    const storedBackup = backup({
      storage_path: stored.storage_path,
      checksum: stored.checksum,
    });
    await expect(service.retrieveBackup(storedBackup)).resolves.toBe(
      '{"orders":[]}',
    );
    await expect(service.backupExists(storedBackup)).resolves.toBe(true);

    await service.deleteBackup(storedBackup);
    expect(r2.delete).toHaveBeenCalledWith(stored.storage_path);
    await expect(service.backupExists(storedBackup)).resolves.toBe(false);
  });

  it("stores and retrieves KV backups and reports missing records", async () => {
    const { service, kv } = createService();

    const stored = await service.storeBackup(
      backup({ id: "backup-kv", storage_provider: "kv" }),
      "kv-data",
      "kv",
    );

    expect(kv.put).toHaveBeenCalledWith("backup:backup-kv", "kv-data", {
      metadata: expect.objectContaining({
        backup_id: "backup-kv",
        restaurant_id: "restaurant-1",
        file_size: 7,
        checksum: stored.checksum,
      }),
    });

    const storedBackup = backup({
      id: "backup-kv",
      storage_provider: "kv",
      checksum: stored.checksum,
    });
    await expect(service.retrieveBackup(storedBackup)).resolves.toBe("kv-data");
    await expect(service.backupExists(storedBackup)).resolves.toBe(true);

    await service.deleteBackup(storedBackup);
    await expect(service.retrieveBackup(storedBackup)).rejects.toThrow(
      "Failed to retrieve backup: Backup file not found in KV storage",
    );
    expect(errorSpy).toHaveBeenCalledWith(
      "Error retrieving backup:",
      expect.any(Error),
    );
  });

  it("wraps unsupported providers and checksum mismatches", async () => {
    const { service } = createService();

    await expect(
      service.storeBackup(backup(), "data", "unknown" as never),
    ).rejects.toThrow("Failed to store backup: Unsupported storage provider");
    await expect(
      service.retrieveBackup(backup({ storage_provider: "unknown" as never })),
    ).rejects.toThrow(
      "Failed to retrieve backup: Unsupported storage provider",
    );
    await expect(
      service.deleteBackup(backup({ storage_provider: "unknown" as never })),
    ).rejects.toThrow("Failed to delete backup: Unsupported storage provider");
    await expect(
      service.backupExists(backup({ storage_provider: "unknown" as never })),
    ).resolves.toBe(false);

    const stored = await service.storeBackup(backup(), "original", "r2");
    await expect(
      service.retrieveBackup(
        backup({ storage_path: stored.storage_path, checksum: "bad" }),
      ),
    ).rejects.toThrow("checksum mismatch");
    expect(errorSpy).toHaveBeenCalledWith(
      "Error storing backup:",
      expect.any(Error),
    );
  });

  it("summarizes R2 usage and continues cleanup after delete failures", async () => {
    const { service, r2 } = createService();
    const first = await service.storeBackup(
      backup({ id: "backup-1" }),
      "first",
      "r2",
    );
    await service.storeBackup(backup({ id: "backup-2" }), "second", "r2");
    r2.delete.mockRejectedValueOnce(new Error("r2 down"));

    await expect(service.getStorageUsage("restaurant-1")).resolves.toEqual({
      total_files: 2,
      total_size_bytes: 11,
      r2_files: 2,
      r2_size_bytes: 11,
      kv_files: 0,
      kv_size_bytes: 0,
    });

    await expect(
      service.cleanupExpiredBackups("restaurant-1", [
        backup({ id: "backup-1", storage_path: first.storage_path }),
        backup({
          id: "backup-2",
          storage_path: "backups/restaurant-1/2026-06-07/backup-2.json",
        }),
      ]),
    ).resolves.toBe(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Failed to cleanup backup backup-1:",
      expect.any(Error),
    );
  });

  it("compresses, encrypts, restores, and validates encryption keys", async () => {
    const { service } = createService();
    const raw = JSON.stringify({ orders: [{ id: 1, total: 100 }] });
    const key = "test-encryption-key";

    const compressed = await service.processDataForStorage(raw, true, false);
    expect(compressed.originalSize).toBe(new Blob([raw]).size);
    expect(compressed.processedData).not.toBe(raw);
    await expect(
      service.processDataFromStorage(compressed.processedData, true, false),
    ).resolves.toBe(raw);

    const encrypted = await service.processDataForStorage(
      raw,
      false,
      true,
      key,
    );
    expect(encrypted.processedData).not.toBe(raw);
    await expect(
      service.processDataFromStorage(encrypted.processedData, false, true, key),
    ).resolves.toBe(raw);

    await expect(
      service.processDataForStorage(raw, false, true),
    ).rejects.toThrow("Encryption key is required");
    await expect(
      service.processDataFromStorage(encrypted.processedData, false, true),
    ).rejects.toThrow("Encryption key is required");
  });

  it("refuses to decrypt with the wrong key and round-trips compress + encrypt", async () => {
    const { service } = createService();
    const raw = JSON.stringify({ restaurant: "台北夜市", orders: [1, 2, 3] });

    const sealed = await service.processDataForStorage(
      raw,
      true,
      true,
      "right-key",
    );

    // AES-GCM authenticates: a different key must fail, never yield garbage.
    await expect(
      service.processDataFromStorage(
        sealed.processedData,
        true,
        true,
        "wrong-key",
      ),
    ).rejects.toThrow("Failed to decrypt backup data");
    await expect(
      service.processDataFromStorage(
        sealed.processedData,
        true,
        true,
        "right-key",
      ),
    ).resolves.toBe(raw);
  });

  it("generates download responses from stored backup data", async () => {
    const { service } = createService();
    const stored = await service.storeBackup(backup(), '{"ok":true}', "r2");

    const response = await service.generateDownloadResponse(
      backup({
        storage_path: stored.storage_path,
        checksum: stored.checksum,
        name: "daily",
        started_at: "2026-06-07T01:02:03.004Z",
      }),
    );

    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="daily_2026-06-07T01-02-03-004Z.json"',
    );
    expect(response.headers.get("Content-Length")).toBe("11");
    await expect(response.text()).resolves.toBe('{"ok":true}');
  });

  it("advertises the UTF-8 byte length of a non-ASCII backup", async () => {
    const { service, r2 } = createService();
    const data = JSON.stringify({ name: "台北" });
    const stored = await service.storeBackup(backup(), data, "r2");

    const response = await service.generateDownloadResponse(
      backup({ storage_path: stored.storage_path, checksum: stored.checksum }),
    );

    const size = String(new TextEncoder().encode(data).byteLength);
    expect(response.headers.get("Content-Length")).toBe(size);
    await expect(response.text()).resolves.toBe(data);
    expect(r2.put).toHaveBeenCalledWith(stored.storage_path, data, {
      customMetadata: expect.objectContaining({ "file-size": size }),
    });
  });
});

it("round trips binary R2 and KV backups and still restores legacy base64 gzip", async () => {
  const { service, r2, kv } = createService();
  const raw = '{"name":"滷肉飯"}';
  const gzip = await service.processDataForStorage(raw, true, false);
  const binary = gzip.processedData as ArrayBuffer;
  expect(new Uint8Array(binary).slice(0, 2)).toEqual(new Uint8Array([31, 139]));
  const legacy = btoa(String.fromCharCode(...new Uint8Array(binary)));
  expect(await service.processDataFromStorage(legacy, true, false)).toBe(raw);
  const stored = await service.storeBackup(backup(), binary, "r2");
  expect(r2.put.mock.calls[0][1]).toBe(binary);
  const data = await service.retrieveBackup({
    ...backup(),
    ...stored,
    metadata: { ...backup().metadata, storage: { binary: true } },
  } as BackupRecord);
  expect(await service.processDataFromStorage(data, true, false)).toBe(raw);
  const record = backup({ id: "kv-binary", storage_provider: "kv" });
  const kvStored = await service.storeBackup(record, binary, "kv");
  const kvData = await service.retrieveBackup({
    ...record,
    ...kvStored,
    metadata: { ...record.metadata, storage: { binary: true } },
  } as BackupRecord);
  expect(kv.get).toHaveBeenCalledWith("backup:kv-binary", "arrayBuffer");
  expect(await service.processDataFromStorage(kvData, true, false)).toBe(raw);
});
