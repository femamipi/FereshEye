import type { NextFunction, Request, Response } from 'express';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { setRequestId } from '../request-context.js';
import {
  auditProtectedOperation,
  PostgresAuditWriter,
  type AuditWriter,
  type TransactionalClient,
} from './audit.js';
import { setSecurityContext } from './context.js';

describe('Postgres audit writer', () => {
  it('sets transaction-local tenant context and commits an append-only audit insert', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const release = vi.fn();
    const writer = new PostgresAuditWriter({
      connect: vi.fn().mockResolvedValue({ query, release } as TransactionalClient),
    });

    await writer.write({
      tenantId: '20000000-0000-4000-8000-000000000001',
      userId: '21000000-0000-4000-8000-000000000001',
      actorType: 'user',
      action: 'property.review',
      resourceType: 'property',
      resourceId: '30000000-0000-4000-8000-000000000001',
      requestId: 'request-1',
      ipAddress: '127.0.0.1',
      userAgent: 'test-agent',
      complianceRelevant: true,
      outcome: 'attempted',
      metadata: { method: 'POST', path: '/properties/1/review' },
    });

    expect(
      query.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/).slice(0, 2).join(' ')),
    ).toEqual(['BEGIN;', "SELECT set_config('app.tenant_id',", 'INSERT INTO', 'COMMIT;']);
    expect(query.mock.calls[1]?.[1]).toEqual(['20000000-0000-4000-8000-000000000001']);
    expect(release).toHaveBeenCalledOnce();
  });

  it('rolls back and releases the connection when the insert fails', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('database unavailable'))
      .mockResolvedValueOnce(undefined);
    const release = vi.fn();
    const writer = new PostgresAuditWriter({
      connect: vi.fn().mockResolvedValue({ query, release } as TransactionalClient),
    });

    await expect(
      writer.write({
        tenantId: 'tenant-1',
        userId: 'user-1',
        actorType: 'user',
        action: 'property.review',
        resourceType: 'property',
        requestId: 'request-1',
        complianceRelevant: false,
        outcome: 'attempted',
        metadata: {},
      }),
    ).rejects.toThrow('database unavailable');

    expect(query).toHaveBeenLastCalledWith('ROLLBACK;');
    expect(release).toHaveBeenCalledOnce();
  });
});

describe('audit middleware', () => {
  function authenticatedRequest(): Request {
    const request = {
      method: 'POST',
      path: '/properties/30000000-0000-4000-8000-000000000001/review',
      ip: '127.0.0.1',
      params: { propertyId: '30000000-0000-4000-8000-000000000001' },
      header: vi.fn((name: string) => (name === 'user-agent' ? 'test-agent' : undefined)),
    } as unknown as Request;
    setRequestId(request, 'request-1');
    setSecurityContext(request, {
      actorType: 'user',
      issuer: 'https://identity.eagleeye.test/',
      subject: 'user-subject',
      userId: '21000000-0000-4000-8000-000000000001',
      tenantId: '20000000-0000-4000-8000-000000000001',
      email: 'analyst@example.test',
      fullName: 'Acquisition Analyst',
      permissions: new Set(['properties:review']),
    });
    return request;
  }

  it('persists attempted and succeeded events around the protected handler', async () => {
    const sequence: string[] = [];
    const writer: AuditWriter = {
      write: vi.fn(async (record) => {
        sequence.push('audit');
        expect(record).toMatchObject({
          tenantId: '20000000-0000-4000-8000-000000000001',
          userId: '21000000-0000-4000-8000-000000000001',
          actorType: 'user',
          action: 'property.review',
          resourceType: 'property',
          requestId: 'request-1',
          outcome: 'attempted',
          metadata: {
            method: 'POST',
            authorization: 'granted',
          },
        });
        expect(JSON.stringify(record)).not.toContain('Bearer');
      }),
    };
    const next = vi.fn(() => sequence.push('handler')) as NextFunction;
    const response = Object.assign(new EventEmitter(), {
      statusCode: 204,
      writableFinished: true,
    }) as unknown as Response;

    await auditProtectedOperation(writer, {
      action: 'property.review',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
      complianceRelevant: true,
    })(authenticatedRequest(), response, next);

    expect(sequence).toEqual(['audit', 'handler']);
    expect(next).toHaveBeenCalledWith();
    response.emit('finish');
    await vi.waitFor(() => {
      expect(writer.write).toHaveBeenCalledTimes(2);
    });
    expect(writer.write).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcome: 'succeeded',
        metadata: expect.objectContaining({ statusCode: 204 }),
      }),
    );
  });

  it('records a failed completion when a protected handler returns an error status', async () => {
    const writer: AuditWriter = {
      write: vi.fn().mockResolvedValue(undefined),
    };
    const response = Object.assign(new EventEmitter(), {
      statusCode: 500,
      writableFinished: true,
    }) as unknown as Response;

    await auditProtectedOperation(writer, {
      action: 'property.review',
      resourceType: 'property',
    })(authenticatedRequest(), response, vi.fn() as NextFunction);
    response.emit('finish');

    await vi.waitFor(() => {
      expect(writer.write).toHaveBeenLastCalledWith(expect.objectContaining({ outcome: 'failed' }));
    });
  });

  it('fails closed when the audit record cannot be persisted', async () => {
    const failure = new Error('audit database unavailable');
    const writer: AuditWriter = {
      write: vi.fn().mockRejectedValue(failure),
    };
    const next = vi.fn() as NextFunction;

    await auditProtectedOperation(writer, {
      action: 'property.review',
      resourceType: 'property',
    })(authenticatedRequest(), {} as Response, next);

    expect(next).toHaveBeenCalledWith(failure);
    expect(next).not.toHaveBeenCalledWith();
  });
});
