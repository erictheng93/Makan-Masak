import { afterAll, beforeAll, expect, it } from "vitest";
import { images, restaurants } from "@makanmasak/database";
import {
  createTestDatabase,
  type TestDatabase,
} from "@makanmasak/database/testing";
import { ImageService } from "../../services/image-service";
import type { Env } from "../../types/env";

const restaurantId = "image-list-test";
let testDb: TestDatabase;
let service: ImageService;
beforeAll(async () => {
  testDb = await createTestDatabase();
  await testDb.drizzle.insert(restaurants).values({
    id: restaurantId,
    name: "Image Test",
    type: "restaurant",
    category: "casual",
    address: "1 St",
    district: "Central",
    phone: "0200000000",
  });
  service = new ImageService({
    DB: testDb.bindings.DB,
    IMAGE_CACHE: testDb.bindings.CACHE_KV,
    IMAGE_API_BASE_URL: "https://images.test",
  } as Env);
});
afterAll(async () => {
  await testDb?.dispose();
});

it("filters, counts and sorts active images and preserves independent metadata edits", async () => {
  for (const [id, size, uploadedBy, tags] of [
    ["large", 100, "user-a", ["new", "top%"]],
    ["small", 50, "user-a", ["new", "top%"]],
    ["wrong-tag", 10, "user-a", ["new", "top1"]],
    ["wrong-user", 1, "user-b", ["new", "top%"]],
  ] as const) {
    expect(
      await service.saveImageMetadata(
        {
          filename: id,
          originalFilename: id,
          mimeType: "image/png",
          uploadedBy,
          restaurantId,
          size,
          tags: [...tags],
          variants: {},
          uploadedAt: new Date().toISOString(),
          caption: "first",
        },
        id,
      ),
    ).toMatchObject({ success: true });
  }
  await Promise.all([
    service.updateImageMetadata("small", { altText: "thumbnail" }),
    service.updateImageMetadata("small", { caption: "updated" }),
  ]);
  const result = await service.listImages({
    restaurantId,
    uploadedBy: "user-a",
    tags: ["top%", "new"],
    sortBy: "size",
    sortOrder: "ASC",
    limit: 1,
  });
  expect(result.data?.total).toBe(2);
  expect(result.data?.images).toMatchObject([
    {
      id: "small",
      tags: ["new", "top%"],
      altText: "thumbnail",
      caption: "updated",
    },
  ]);
});

it("lists and repairs legacy images with unusable metadata", async () => {
  await testDb.drizzle.insert(images).values(
    ["invalid-json", "null"].map((metadata, index) => ({
      id: `legacy-${index}`,
      filename: "legacy.png",
      originalFilename: "legacy.png",
      mimeType: "image/png",
      size: 1,
      category: "legacy",
      restaurantId,
      metadata,
    })),
  );
  const options = { restaurantId, category: "legacy" };
  expect((await service.listImages(options)).data?.total).toBe(2);
  expect(
    (await service.listImages({ ...options, tags: ["repaired"] })).data?.total,
  ).toBe(0);
  expect((await service.getImageMetadata("legacy-0")).data?.id).toBe(
    "legacy-0",
  );
  expect(
    await service.updateImageMetadata("legacy-0", { tags: ["repaired"] }),
  ).toMatchObject({ success: true });
  expect(
    (await service.listImages({ ...options, tags: ["repaired"] })).data?.images,
  ).toMatchObject([{ id: "legacy-0", tags: ["repaired"] }]);
});

it("returns the committed job result even if KV still says pending", async () => {
  const imageId = "job-image";
  await testDb.drizzle.insert(images).values({
    id: imageId,
    filename: "job.png",
    originalFilename: "job.png",
    mimeType: "image/png",
    size: 1,
    category: "jobs",
    restaurantId,
  });
  const { jobId } = await service.createProcessingJob(imageId, [], ["small"]);
  expect(jobId).toBeDefined();
  expect(await service.updateJobStatus(jobId!, "completed", 100)).toMatchObject(
    {
      success: true,
    },
  );
  await testDb.bindings.CACHE_KV.put(
    `job:${jobId}`,
    JSON.stringify({ id: jobId, imageId, status: "pending" }),
  );

  const owner = { id: "owner", username: "owner", role: 1, restaurantId };
  expect(await service.getJobStatus(jobId!, owner)).toMatchObject({
    success: true,
    job: {
      id: jobId,
      imageId,
      status: "completed",
      progress: 100,
      variants: ["small"],
    },
  });
});
