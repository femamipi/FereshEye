import { z } from 'zod';
import type { DocumentMetadataResource, ImageMetadataResource } from '@eagleeye/shared';
import type { AuditRecord } from '../auth/audit.js';
import { notFound } from '../errors.js';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';

const optionalUri = z.string().trim().min(1).max(2048).nullable().optional();
const optionalText = z.string().trim().min(1).max(255).nullable().optional();
const optionalJson = z.record(z.string(), z.unknown()).nullable().optional();
const optionalDateTime = z.string().datetime({ offset: true }).nullable().optional();
const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .optional();
const optionalPositiveInt = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER)
  .nullable()
  .optional();

export const mediaListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

export const imageIdParamsSchema = z.object({ imageId: z.string().uuid() });
export const documentIdParamsSchema = z.object({ documentId: z.string().uuid() });

const imageMetadataFields = {
  imageType: z.string().trim().min(1).max(100),
  imageUri: z.string().trim().min(1).max(2048),
  thumbnailUri: optionalUri,
  sourceUrl: optionalUri,
  capturedAt: optionalDateTime,
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  widthPx: optionalPositiveInt,
  heightPx: optionalPositiveInt,
  fileSizeBytes: optionalPositiveInt,
  contentHash: z.string().trim().min(8).max(255).nullable().optional(),
  licenseType: optionalText,
  usageRestrictions: optionalJson,
  metadata: optionalJson,
};

function hasCoordinatePair(value: {
  latitude?: number | null;
  longitude?: number | null;
}): boolean {
  return (
    (value.latitude === undefined && value.longitude === undefined) ||
    (value.latitude === null && value.longitude === null) ||
    (typeof value.latitude === 'number' && typeof value.longitude === 'number')
  );
}

export const createImageMetadataSchema = z
  .object(imageMetadataFields)
  .refine(hasCoordinatePair, { message: 'Latitude and longitude must be provided together' });

const { imageUri: _immutableImageUri, ...updateImageMetadataFields } = imageMetadataFields;
void _immutableImageUri;

export const updateImageMetadataSchema = z
  .object(updateImageMetadataFields)
  .partial()
  .refine(hasCoordinatePair, { message: 'Latitude and longitude must be provided together' })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const createDocumentMetadataSchema = z.object({
  documentType: z.string().trim().min(1).max(100),
  title: optionalText,
  fileUri: z.string().trim().min(1).max(2048),
  sourceUrl: optionalUri,
  documentDate: optionalDate,
  contentHash: z.string().trim().min(8).max(255).nullable().optional(),
  licenseType: optionalText,
  metadata: optionalJson,
});

export const updateDocumentMetadataSchema = createDocumentMetadataSchema
  .omit({ fileUri: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export type CreateImageMetadataInput = z.infer<typeof createImageMetadataSchema>;
export type UpdateImageMetadataInput = z.infer<typeof updateImageMetadataSchema>;
export type CreateDocumentMetadataInput = z.infer<typeof createDocumentMetadataSchema>;
export type UpdateDocumentMetadataInput = z.infer<typeof updateDocumentMetadataSchema>;

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

const imageProjection = `jsonb_build_object(
  'imageId', image_id, 'propertyId', property_id, 'imageType', image_type,
  'imageUri', image_uri, 'thumbnailUri', thumbnail_uri, 'sourceUrl', source_url,
  'capturedAt', captured_at, 'uploadedAt', uploaded_at,
  'latitude', latitude, 'longitude', longitude, 'widthPx', width_px,
  'heightPx', height_px, 'fileSizeBytes', file_size_bytes,
  'contentHash', content_hash, 'licenseType', license_type,
  'usageRestrictions', usage_restrictions, 'imageQualityScore', image_quality_score,
  'metadata', metadata, 'createdAt', created_at
)`;

const documentProjection = `jsonb_build_object(
  'documentId', document_id, 'propertyId', property_id,
  'documentType', document_type, 'title', title, 'fileUri', file_uri,
  'sourceUrl', source_url, 'documentDate', document_date,
  'contentHash', content_hash, 'licenseType', license_type,
  'metadata', metadata, 'createdAt', created_at
)`;

async function one<T>(
  client: CoreDatabaseClient,
  sql: string,
  parameters: readonly unknown[],
  message: string,
): Promise<T> {
  const result = await client.query<JsonRow>(sql, parameters);
  if (!result.rows[0]) {
    throw notFound(message);
  }
  return result.rows[0].item as T;
}

const imageUpdateColumns: Record<keyof UpdateImageMetadataInput, string> = {
  imageType: 'image_type',
  thumbnailUri: 'thumbnail_uri',
  sourceUrl: 'source_url',
  capturedAt: 'captured_at',
  latitude: 'latitude',
  longitude: 'longitude',
  widthPx: 'width_px',
  heightPx: 'height_px',
  fileSizeBytes: 'file_size_bytes',
  contentHash: 'content_hash',
  licenseType: 'license_type',
  usageRestrictions: 'usage_restrictions',
  metadata: 'metadata',
};

const documentUpdateColumns: Record<keyof UpdateDocumentMetadataInput, string> = {
  documentType: 'document_type',
  title: 'title',
  sourceUrl: 'source_url',
  documentDate: 'document_date',
  contentHash: 'content_hash',
  licenseType: 'license_type',
  metadata: 'metadata',
};

function updateParts<T extends object>(
  input: T,
  columns: Record<keyof T, string>,
): { assignments: string[]; values: unknown[] } {
  const entries = Object.entries(input) as Array<[keyof T, unknown]>;
  return {
    assignments: entries.map(([field], index) => `${columns[field]} = $${index + 2}`),
    values: entries.map(([, value]) => value),
  };
}

export interface MediaService {
  listImages(tenantId: string, propertyId: string, limit: number): Promise<ImageMetadataResource[]>;
  getImage(tenantId: string, imageId: string): Promise<ImageMetadataResource>;
  createImage(
    propertyId: string,
    input: CreateImageMetadataInput,
    audit: AuditRecord,
  ): Promise<ImageMetadataResource>;
  updateImage(
    imageId: string,
    input: UpdateImageMetadataInput,
    audit: AuditRecord,
  ): Promise<ImageMetadataResource>;
  deleteImage(imageId: string, audit: AuditRecord): Promise<void>;
  listDocuments(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<DocumentMetadataResource[]>;
  getDocument(tenantId: string, documentId: string): Promise<DocumentMetadataResource>;
  createDocument(
    propertyId: string,
    input: CreateDocumentMetadataInput,
    audit: AuditRecord,
  ): Promise<DocumentMetadataResource>;
  updateDocument(
    documentId: string,
    input: UpdateDocumentMetadataInput,
    audit: AuditRecord,
  ): Promise<DocumentMetadataResource>;
  deleteDocument(documentId: string, audit: AuditRecord): Promise<void>;
}

export class PostgresMediaService implements MediaService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async listImages(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<ImageMetadataResource[]> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT ${imageProjection} AS item FROM property_images
         WHERE property_id = $1 ORDER BY captured_at DESC NULLS LAST, image_id DESC LIMIT $2;`,
        [propertyId, limit],
      );
      return result.rows.map((row) => row.item as ImageMetadataResource);
    });
  }

  public async getImage(tenantId: string, imageId: string): Promise<ImageMetadataResource> {
    return this.transactions.read(tenantId, (client) =>
      one<ImageMetadataResource>(
        client,
        `SELECT ${imageProjection} AS item FROM property_images WHERE image_id = $1;`,
        [imageId],
        'Image metadata not found',
      ),
    );
  }

  public async createImage(
    propertyId: string,
    input: CreateImageMetadataInput,
    audit: AuditRecord,
  ): Promise<ImageMetadataResource> {
    return this.transactions.mutate(
      audit,
      (client) =>
        one<ImageMetadataResource>(
          client,
          `INSERT INTO property_images (
           tenant_id, property_id, uploaded_by_user_id, image_type, image_uri,
           thumbnail_uri, source_url, captured_at, uploaded_at, latitude, longitude,
           geom, width_px, height_px, file_size_bytes, content_hash, license_type,
           usage_restrictions, metadata
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, now(), $9, $10,
           CASE WHEN $9::numeric IS NULL OR $10::numeric IS NULL THEN NULL
             ELSE ST_SetSRID(ST_MakePoint($10, $9), 4326) END,
           $11, $12, $13, $14, $15, $16, $17
         ) RETURNING ${imageProjection} AS item;`,
          [
            audit.tenantId,
            propertyId,
            audit.userId ?? null,
            input.imageType,
            input.imageUri,
            input.thumbnailUri ?? null,
            input.sourceUrl ?? null,
            input.capturedAt ?? null,
            input.latitude ?? null,
            input.longitude ?? null,
            input.widthPx ?? null,
            input.heightPx ?? null,
            input.fileSizeBytes ?? null,
            input.contentHash ?? null,
            input.licenseType ?? null,
            input.usageRestrictions ?? null,
            input.metadata ?? null,
          ],
          'Property not found',
        ),
      (image) => image.imageId,
    );
  }

  public async updateImage(
    imageId: string,
    input: UpdateImageMetadataInput,
    audit: AuditRecord,
  ): Promise<ImageMetadataResource> {
    return this.transactions.mutate(audit, async (client) => {
      const { assignments, values } = updateParts(input, imageUpdateColumns);
      const result = await client.query(
        `UPDATE property_images SET ${assignments.join(', ')}
         WHERE image_id = $1 RETURNING image_id;`,
        [imageId, ...values],
      );
      if (result.rowCount === 0) {
        throw notFound('Image metadata not found');
      }
      if ('latitude' in input || 'longitude' in input) {
        await client.query(
          `UPDATE property_images
           SET geom = CASE WHEN latitude IS NULL OR longitude IS NULL THEN NULL
             ELSE ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) END
           WHERE image_id = $1;`,
          [imageId],
        );
      }
      return one<ImageMetadataResource>(
        client,
        `SELECT ${imageProjection} AS item FROM property_images WHERE image_id = $1;`,
        [imageId],
        'Image metadata not found',
      );
    });
  }

  public async deleteImage(imageId: string, audit: AuditRecord): Promise<void> {
    await this.remove('property_images', 'image_id', imageId, audit, 'Image metadata not found');
  }

  public async listDocuments(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<DocumentMetadataResource[]> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT ${documentProjection} AS item FROM property_documents
         WHERE property_id = $1 ORDER BY document_date DESC NULLS LAST, document_id DESC LIMIT $2;`,
        [propertyId, limit],
      );
      return result.rows.map((row) => row.item as DocumentMetadataResource);
    });
  }

  public async getDocument(
    tenantId: string,
    documentId: string,
  ): Promise<DocumentMetadataResource> {
    return this.transactions.read(tenantId, (client) =>
      one<DocumentMetadataResource>(
        client,
        `SELECT ${documentProjection} AS item FROM property_documents WHERE document_id = $1;`,
        [documentId],
        'Document metadata not found',
      ),
    );
  }

  public async createDocument(
    propertyId: string,
    input: CreateDocumentMetadataInput,
    audit: AuditRecord,
  ): Promise<DocumentMetadataResource> {
    return this.transactions.mutate(
      audit,
      (client) =>
        one<DocumentMetadataResource>(
          client,
          `INSERT INTO property_documents (
           tenant_id, property_id, uploaded_by_user_id, document_type, title,
           file_uri, source_url, document_date, content_hash, license_type, metadata
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING ${documentProjection} AS item;`,
          [
            audit.tenantId,
            propertyId,
            audit.userId ?? null,
            input.documentType,
            input.title ?? null,
            input.fileUri,
            input.sourceUrl ?? null,
            input.documentDate ?? null,
            input.contentHash ?? null,
            input.licenseType ?? null,
            input.metadata ?? null,
          ],
          'Property not found',
        ),
      (document) => document.documentId,
    );
  }

  public async updateDocument(
    documentId: string,
    input: UpdateDocumentMetadataInput,
    audit: AuditRecord,
  ): Promise<DocumentMetadataResource> {
    return this.transactions.mutate(audit, async (client) => {
      const { assignments, values } = updateParts(input, documentUpdateColumns);
      return one<DocumentMetadataResource>(
        client,
        `UPDATE property_documents SET ${assignments.join(', ')}
         WHERE document_id = $1 RETURNING ${documentProjection} AS item;`,
        [documentId, ...values],
        'Document metadata not found',
      );
    });
  }

  public async deleteDocument(documentId: string, audit: AuditRecord): Promise<void> {
    await this.remove(
      'property_documents',
      'document_id',
      documentId,
      audit,
      'Document metadata not found',
    );
  }

  private async remove(
    table: 'property_images' | 'property_documents',
    key: 'image_id' | 'document_id',
    id: string,
    audit: AuditRecord,
    message: string,
  ): Promise<void> {
    await this.transactions.mutate(audit, async (client) => {
      const result = await client.query(`DELETE FROM ${table} WHERE ${key} = $1;`, [id]);
      if (result.rowCount === 0) {
        throw notFound(message);
      }
    });
  }
}
