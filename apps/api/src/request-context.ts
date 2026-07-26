import crypto from 'node:crypto';
import type { Request } from 'express';

interface RequestWithId extends Request {
  requestId: string;
}

const requestIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export function normalizeRequestId(value: string | undefined): string {
  return value && requestIdPattern.test(value) ? value : crypto.randomUUID();
}

export function getRequestId(request: Request): string {
  return (request as RequestWithId).requestId;
}

export function setRequestId(request: Request, requestId: string): void {
  (request as RequestWithId).requestId = requestId;
}
