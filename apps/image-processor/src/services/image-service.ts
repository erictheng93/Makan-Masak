import type { Blob as WorkerBlob } from "@cloudflare/workers-types";
import type {
  Env,
  ImageMetadata,
  ImageProcessingJob,
  ImageAnalytics,
  ImageTransformation,
  StoredImageObject,
} from "../types/env";
import {
  ImageService as DatabaseImageService,
  type Image,
} from "@makanmasak/database";
import type { AuthUser } from "../middleware/auth";

type DatabaseImageServiceInstance = InstanceType<typeof DatabaseImageService>;
type CreateImageData = Parameters<
  DatabaseImageServiceInstance["createImage"]
>[0];

function toImageMetadata(result: Image, detail: boolean): ImageMetadata {
  let dbMetadata: Pick<
    ImageMetadata,
    "tags" | "altText" | "caption" | "exifData"
  > = {};
  if (result.metadata) {
    try {
      dbMetadata = JSON.parse(result.metadata) ?? {};
    } catch {
      // Older images allow arbitrary text in metadata. Their base fields still render.
    }
  }
  return {
    id: result.id,
    filename: result.filename,
    originalFilename: result.originalFilename,
    mimeType: result.mimeType,
    size: result.size,
    width: result.width ?? undefined,
    height: result.height ?? undefined,
    variants: result.variants ? JSON.parse(result.variants) : detail ? [] : {},
    uploadedAt:
      result.uploadedAt instanceof Date
        ? result.uploadedAt.toISOString()
        : String(result.uploadedAt),
    uploadedBy: result.uploadedBy !== null ? result.uploadedBy : undefined,
    restaurantId:
      result.restaurantId !== null ? result.restaurantId : undefined,
    category: result.category,
    tags: dbMetadata.tags,
    altText: dbMetadata.altText,
    caption: dbMetadata.caption,
    ...(detail && { exifData: dbMetadata.exifData }),
  };
}

const parseProcessingJobId = (jobId: string): number | null => {
  const id = Number(jobId);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const stripTrailingSlashes = (value: string): string => {
  let end = value.length;

  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }

  return end === value.length ? value : value.slice(0, end);
};

/**
 * Image service for database operations and metadata management
 */
export class ImageService {
  private cache: KVNamespace;
  private dbImageService: DatabaseImageServiceInstance;
  private imagesBucket: Env["IMAGES_BUCKET"];
  private imageBaseUrl: string;

  constructor(env: Env) {
    this.cache = env.IMAGE_CACHE;
    this.dbImageService = new DatabaseImageService(env.DB, env);
    this.imagesBucket = env.IMAGES_BUCKET;
    this.imageBaseUrl = stripTrailingSlashes(env.IMAGE_API_BASE_URL);
  }

  generateImageUrl(imageId: string, variant: string): string {
    return `${this.imageBaseUrl}/images/${encodeURIComponent(
      imageId,
    )}/${encodeURIComponent(variant)}`;
  }

  imageObjectKey(imageId: string, variant: string): string {
    return `${imageId}/${variant}`;
  }

  buildVariantUrls(
    imageId: string,
    variants: string[],
  ): Record<string, string> {
    return variants.reduce<Record<string, string>>((urls, variant) => {
      urls[variant] = this.generateImageUrl(imageId, variant);
      return urls;
    }, {});
  }

  async putImageVariant(
    imageId: string,
    variant: string,
    file: File,
  ): Promise<void> {
    await this.imagesBucket.put(
      this.imageObjectKey(imageId, variant),
      // A multipart File is a native Worker Blob with a known size. DOM and
      // Workers disagree on the overload order of stream().getReader().
      file as unknown as WorkerBlob,
      {
        httpMetadata: {
          contentType: file.type || "application/octet-stream",
        },
        customMetadata: {
          imageId,
          variant,
          originalFilename: file.name,
        },
      },
    );
  }

  async getImageVariant(imageId: string, variant: string) {
    return this.imagesBucket.get(this.imageObjectKey(imageId, variant));
  }

  async deleteImageVariants(
    imageId: string,
    variants: Iterable<string>,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      await Promise.all(
        Array.from(new Set(variants)).map((variant) =>
          this.imagesBucket.delete(this.imageObjectKey(imageId, variant)),
        ),
      );

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to delete image",
      };
    }
  }

  async listStoredImages(options: {
    cursor?: string;
    limit?: number;
    prefix?: string;
  }): Promise<{
    success: boolean;
    result?: { images: StoredImageObject[]; cursor?: string };
    error?: string;
  }> {
    try {
      const result = await this.imagesBucket.list({
        cursor: options.cursor,
        limit: options.limit,
        prefix: options.prefix,
      });

      return {
        success: true,
        result: {
          images: result.objects
            .map((object) => {
              const [imageId, variant] = object.key.split("/");
              if (!imageId) return null;
              return {
                id: imageId,
                key: object.key,
                variant: variant || "original",
                uploaded: object.uploaded.toISOString(),
              };
            })
            .filter((image): image is StoredImageObject => image !== null),
          cursor: result.truncated ? result.cursor : undefined,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to list images",
      };
    }
  }

  /**
   * Save image metadata to database
   */
  async saveImageMetadata(
    metadata: Omit<ImageMetadata, "id">,
    imageId?: string,
  ): Promise<{ success: boolean; id?: string; error?: string }> {
    try {
      // ID will be generated by the database service

      // Use database service to create image record
      const imageData: CreateImageData = {
        id: imageId,
        filename: metadata.filename,
        originalFilename: metadata.originalFilename,
        mimeType: metadata.mimeType,
        size: metadata.size,
        width: metadata.width,
        height: metadata.height,
        category: metadata.category || "general",
        restaurantId: String(metadata.restaurantId || 1),
        uploadedBy: metadata.uploadedBy,
        variants: metadata.variants,
        metadata: {
          tags: metadata.tags,
          altText: metadata.altText,
          caption: metadata.caption,
          exifData: metadata.exifData,
        },
      };

      const result = await this.dbImageService.createImage(imageData);
      // D1 has committed. A cache miss must never trigger the route's R2 rollback.
      await this.cacheMetadata({ ...metadata, id: result.id });
      return { success: true, id: result.id };
    } catch (error) {
      console.error("Error saving image metadata:", error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to save metadata",
      };
    }
  }

  private async cacheMetadata(metadata: ImageMetadata): Promise<void> {
    try {
      await this.cache.put(`image:${metadata.id}`, JSON.stringify(metadata), {
        expirationTtl: 3600,
      });
    } catch (error) {
      console.error("Image metadata cache write failed:", error);
    }
  }

  /**
   * Get image metadata by ID
   */
  async getImageMetadata(
    imageId: string,
  ): Promise<{ success: boolean; data?: ImageMetadata; error?: string }> {
    try {
      const cached = await this.cache.get(`image:${imageId}`);
      if (cached) return { success: true, data: JSON.parse(cached) };
    } catch (error) {
      console.error("Image metadata cache read failed:", error);
    }

    try {
      // Fetch from database using service
      const result = await this.dbImageService.getImage(imageId);

      if (!result) {
        return {
          success: false,
          error: "Image not found",
        };
      }

      // Parse metadata from database service result
      const metadata = toImageMetadata(result, true);

      await this.cacheMetadata(metadata);
      return {
        success: true,
        data: metadata,
      };
    } catch (error) {
      console.error("Error getting image metadata:", error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to get metadata",
      };
    }
  }

  /**
   * Update image metadata
   */
  async updateImageMetadata(
    imageId: string,
    updates: Partial<Omit<ImageMetadata, "id" | "filename" | "uploadedAt">>,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const hasUpdates =
        updates.altText !== undefined ||
        updates.caption !== undefined ||
        updates.category !== undefined ||
        updates.tags !== undefined ||
        updates.variants !== undefined;

      if (!hasUpdates) {
        return {
          success: false,
          error: "No fields to update",
        };
      }

      const { category, variants, tags, altText, caption } = updates;
      const metadataPatch =
        tags !== undefined || altText !== undefined || caption !== undefined
          ? { tags, altText, caption }
          : undefined;
      await this.dbImageService.updateImage(
        imageId,
        { category, variants },
        metadataPatch,
      );

      // Invalidate cache
      await this.cache.delete(`image:${imageId}`);

      return { success: true };
    } catch (error) {
      console.error("Error updating image metadata:", error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to update metadata",
      };
    }
  }

  /**
   * Delete image metadata
   */
  async deleteImageMetadata(
    imageId: string,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      // Use database service for soft delete
      await this.dbImageService.deleteImage(imageId);

      // Remove from cache
      await this.cache.delete(`image:${imageId}`);

      return { success: true };
    } catch (error) {
      console.error("Error deleting image metadata:", error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to delete metadata",
      };
    }
  }

  /**
   * List images with filtering and pagination
   */
  async listImages(
    options: {
      restaurantId?: string;
      category?: string;
      uploadedBy?: string;
      tags?: string[];
      page?: number;
      limit?: number;
      sortBy?: "uploaded_at" | "filename" | "size";
      sortOrder?: "ASC" | "DESC";
    } = {},
  ): Promise<{
    success: boolean;
    data?: { images: ImageMetadata[]; total: number };
    error?: string;
  }> {
    try {
      const { page = 1, limit = 20, ...filters } = options;
      const { rows, total } = await this.dbImageService.listImages({
        ...filters,
        offset: (page - 1) * limit,
        limit,
      });
      return {
        success: true,
        data: { images: rows.map((row) => toImageMetadata(row, false)), total },
      };
    } catch (error) {
      console.error("Error listing images:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to list images",
      };
    }
  }

  /**
   * Create processing job
   */
  async createProcessingJob(
    imageId: string,
    transformations: ImageTransformation[],
    variants: string[],
  ): Promise<{ success: boolean; jobId?: string; error?: string }> {
    try {
      const dbJob = await this.dbImageService.createProcessingJob({
        imageId,
        jobType: "transformation",
        inputParams: {
          transformations,
          variants,
        },
      });
      return { success: true, jobId: String(dbJob.id) };
    } catch (error) {
      console.error("Error creating processing job:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to create job",
      };
    }
  }

  /**
   * Update processing job status
   */
  async updateJobStatus(
    jobId: string,
    status: ImageProcessingJob["status"],
    progress?: number,
    error?: string,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const dbJobId = parseProcessingJobId(jobId);
      if (dbJobId === null) {
        return {
          success: false,
          error: "Invalid job ID",
        };
      }

      await this.dbImageService.updateProcessingJobStatus(
        dbJobId,
        status,
        progress !== undefined ? { progress } : undefined,
        error,
      );

      return { success: true };
    } catch (error) {
      console.error("Error updating job status:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to update job",
      };
    }
  }

  /**
   * Get processing job status
   */
  async getJobStatus(
    jobId: string,
    user: AuthUser,
  ): Promise<{ success: boolean; job?: ImageProcessingJob; error?: string }> {
    try {
      // A stale KV snapshot can keep a finished job pending for the full TTL.
      const dbJobId = parseProcessingJobId(jobId);
      if (dbJobId === null) {
        return {
          success: false,
          error: "Invalid job ID",
        };
      }

      const result = await this.dbImageService.getProcessingJob(dbJobId);

      if (!result || !(await this.canReadJob(result.imageId, user))) {
        return { success: false, error: "Job not found" };
      }

      const params = result.inputParams ? JSON.parse(result.inputParams) : null;
      return {
        success: true,
        job: {
          id: String(result.id),
          imageId: result.imageId,
          status: result.status as ImageProcessingJob["status"],
          transformations: params?.transformations ?? [],
          variants: params?.variants ?? [],
          createdAt: result.createdAt.toISOString(),
          completedAt: result.completedAt?.toISOString(),
          error: result.error ?? undefined,
          progress: result.outputData
            ? JSON.parse(result.outputData).progress
            : undefined,
        },
      };
    } catch (error) {
      console.error("Error getting job status:", error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to get job status",
      };
    }
  }

  private async canReadJob(imageId: string, user: AuthUser): Promise<boolean> {
    const image = await this.dbImageService.getImage(imageId);
    return (
      !!image &&
      (user.role === 0 ||
        image.uploadedBy === user.id ||
        (user.restaurantId !== undefined &&
          image.restaurantId === user.restaurantId))
    );
  }

  /**
   * Get image analytics
   */
  async getImageAnalytics(
    options: {
      restaurantId?: string;
      dateFrom?: string;
      dateTo?: string;
    } = {},
  ): Promise<{ success: boolean; analytics?: ImageAnalytics; error?: string }> {
    try {
      const [summary, categories, jobs] = await Promise.all([
        this.dbImageService.getImageAnalyticsSummary(options),
        this.dbImageService.getCategoryStats(options),
        this.dbImageService.getJobStats(options),
      ]);
      const totalJobs = jobs.reduce((sum, row) => sum + row.count, 0);
      const failed = jobs.find((row) => row.status === "failed")?.count ?? 0;
      const completed = jobs.find((row) => row.status === "completed");
      const totalSize = summary.total_storage;

      return {
        success: true,
        analytics: {
          totalImages: summary.total_images,
          totalSize,
          avgProcessingTime: completed?.avg_duration || 0,
          mostUsedVariants: [],
          uploadsByCategory: categories.map(({ category, count }) => ({
            category: category || "uncategorized",
            count,
          })),
          errorRate: totalJobs > 0 ? (failed / totalJobs) * 100 : 0,
          storageUsage: { original: totalSize, variants: 0, total: totalSize },
        },
      };
    } catch (error) {
      console.error("Error getting image analytics:", error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to get analytics",
      };
    }
  }

  /**
   * Record image view/access for analytics
   */
  async recordImageView(
    imageId: string,
    variant: string = "original",
  ): Promise<void> {
    try {
      // Use database service for recording views
      await this.dbImageService.recordImageView({
        imageId,
        variant,
      });
    } catch (error) {
      // Log error but don't fail the request
      console.error("Error recording image view:", error);
    }
  }
}
