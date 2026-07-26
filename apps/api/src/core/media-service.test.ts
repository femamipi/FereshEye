import { describe, expect, it, vi } from 'vitest';
import type { AuditRecord } from '../auth/audit.js';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';
import {
  createImageMetadataSchema,
  PostgresMediaService,
  updateDocumentMetadataSchema,
} from './media-service.js';

const audit: AuditRecord = {
  tenantId: 'tenant-1',
  userId: 'user-1',
  actorType: 'user',
  action: 'media.create',
  resourceType: 'media',
  outcome: 'succeeded',
};

describe('media service', () => {
  it('requires coordinate pairs and rejects immutable-only document patches', () => {
    expect(() =>
      createImageMetadataSchema.parse({
        imageType: 'exterior',
        imageUri: 's3://bucket/image.jpg',
        latitude: 30,
      }),
    ).toThrow();
    expect(() => updateDocumentMetadataSchema.parse({ fileUri: 's3://replacement' })).toThrow();
  });

  it('creates tenant-owned image metadata with a derived geometry', async () => {
    const image = { imageId: 'image-1' };
    const query = vi.fn(async () => ({ rows: [{ item: image }], rowCount: 1 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(),
      mutate: vi.fn(async (_audit, work) => work(client)),
    };

    const result = await new PostgresMediaService(transactions).createImage(
      'property-1',
      {
        imageType: 'exterior',
        imageUri: 's3://bucket/image.jpg',
        latitude: 30,
        longitude: -90,
      },
      audit,
    );

    expect(result).toBe(image);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('ST_SetSRID(ST_MakePoint'),
      expect.arrayContaining(['tenant-1', 'property-1', 'user-1']),
    );
    expect(query.mock.calls[0]?.[0]).not.toContain('SELECT *');
  });

  it('uses RLS-scoped updates and rejects missing tenant rows', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(),
      mutate: vi.fn(async (_audit, work) => work(client)),
    };

    await expect(
      new PostgresMediaService(transactions).updateImage(
        '00000000-0000-4000-8000-000000000001',
        { imageType: 'kitchen' },
        audit,
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('never projects extracted document text', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client = { query, release: vi.fn() } as unknown as CoreDatabaseClient;
    const transactions: TenantTransactionRunner = {
      read: vi.fn(async (_tenant, work) => work(client)),
      mutate: vi.fn(),
    };

    await new PostgresMediaService(transactions).listDocuments('tenant-1', 'property-1', 50);

    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).not.toContain('extracted_text');
    expect(sql).not.toContain('SELECT *');
  });
});
