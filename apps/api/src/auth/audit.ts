import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { unauthorized } from '../errors.js';
import { getRequestId } from '../request-context.js';
import { getSecurityContext, type SecurityContext } from './context.js';

export interface AuditRecord {
  tenantId: string;
  userId?: string;
  serviceAccountId?: string;
  actorType: SecurityContext['actorType'];
  action: string;
  resourceType: string;
  resourceId?: string;
  requestId: string;
  ipAddress?: string;
  userAgent?: string;
  complianceRelevant: boolean;
  outcome: 'attempted' | 'succeeded' | 'failed';
  metadata: Readonly<Record<string, unknown>>;
}

export interface AuditWriter {
  write(record: AuditRecord): Promise<void>;
}

export interface TransactionalClient {
  query(sql: string, parameters?: unknown[]): Promise<unknown>;
  release(): void;
}

export interface TransactionalDatabase {
  connect(): Promise<TransactionalClient>;
}

export async function insertAuditRecord(
  client: Pick<TransactionalClient, 'query'>,
  record: AuditRecord,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (
       tenant_id,
       user_id,
       service_account_id,
       actor_type,
       action,
       resource_type,
       resource_id,
       after_state,
       request_id,
       ip_address,
       user_agent,
       compliance_relevant,
       outcome
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13);`,
    [
      record.tenantId,
      record.userId ?? null,
      record.serviceAccountId ?? null,
      record.actorType,
      record.action,
      record.resourceType,
      record.resourceId ?? null,
      JSON.stringify(record.metadata),
      record.requestId,
      record.ipAddress ?? null,
      record.userAgent ?? null,
      record.complianceRelevant,
      record.outcome,
    ],
  );
}

export class PostgresAuditWriter implements AuditWriter {
  public constructor(private readonly database: TransactionalDatabase) {}

  public async write(record: AuditRecord): Promise<void> {
    const client = await this.database.connect();
    try {
      await client.query('BEGIN;');
      await client.query("SELECT set_config('app.tenant_id', $1, true);", [record.tenantId]);
      await insertAuditRecord(client, record);
      await client.query('COMMIT;');
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  }
}

export interface AuditOperation {
  action: string;
  resourceType: string;
  resourceId?: (request: Request) => string | undefined;
  complianceRelevant?: boolean;
  transactionalSuccess?: boolean;
}

function actorIdentifiers(context: SecurityContext): {
  userId?: string;
  serviceAccountId?: string;
} {
  return context.actorType === 'user'
    ? { userId: context.userId }
    : { serviceAccountId: context.serviceAccountId };
}

export function auditProtectedOperation(
  writer: AuditWriter,
  operation: AuditOperation,
): RequestHandler {
  return async (request: Request, response: Response, next: NextFunction) => {
    try {
      const context = getSecurityContext(request);
      if (!context) {
        next(unauthorized());
        return;
      }

      const baseRecord = {
        tenantId: context.tenantId,
        ...actorIdentifiers(context),
        actorType: context.actorType,
        action: operation.action,
        resourceType: operation.resourceType,
        resourceId: operation.resourceId?.(request),
        requestId: getRequestId(request),
        ipAddress: request.ip,
        userAgent: request.header('user-agent'),
        complianceRelevant: operation.complianceRelevant ?? false,
      };
      const baseMetadata = {
        method: request.method,
        path: request.path,
        authorization: 'granted',
      };

      await writer.write({
        ...baseRecord,
        outcome: 'attempted',
        metadata: {
          ...baseMetadata,
        },
      });

      let completionRecorded = false;
      const recordCompletion = (outcome: 'succeeded' | 'failed'): void => {
        if (completionRecorded) {
          return;
        }
        completionRecorded = true;
        if (outcome === 'succeeded' && operation.transactionalSuccess) {
          return;
        }
        void writer
          .write({
            ...baseRecord,
            outcome,
            metadata: {
              ...baseMetadata,
              statusCode: response.statusCode,
            },
          })
          .catch((error: unknown) => {
            request.log?.error(
              { err: error, requestId: getRequestId(request), auditOutcome: outcome },
              'Failed to persist audit completion event',
            );
          });
      };

      response.once('finish', () => {
        recordCompletion(response.statusCode < 400 ? 'succeeded' : 'failed');
      });
      response.once('close', () => {
        if (!response.writableFinished) {
          recordCompletion('failed');
        }
      });
      next();
    } catch (error) {
      next(error);
    }
  };
}
