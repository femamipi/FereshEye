import type { Request } from 'express';
import type { Permission } from './permissions.js';

export interface VerifiedUserIdentity {
  actorType: 'user';
  issuer: string;
  subject: string;
}

export interface UserSecurityContext {
  actorType: 'user';
  issuer: string;
  subject: string;
  userId: string;
  tenantId: string;
  email: string;
  fullName: string;
  permissions: ReadonlySet<Permission>;
}

export interface ServiceSecurityContext {
  actorType: 'service_account';
  serviceAccountId: string;
  tenantId: string;
  accountName: string;
  permissions: ReadonlySet<Permission>;
}

export type SecurityContext = UserSecurityContext | ServiceSecurityContext;

export interface AuthenticatedRequest extends Request {
  verifiedIdentity?: VerifiedUserIdentity;
  securityContext?: SecurityContext;
}

export function getVerifiedIdentity(request: Request): VerifiedUserIdentity | undefined {
  return (request as AuthenticatedRequest).verifiedIdentity;
}

export function setVerifiedIdentity(request: Request, identity: VerifiedUserIdentity): void {
  (request as AuthenticatedRequest).verifiedIdentity = identity;
}

export function getSecurityContext(request: Request): SecurityContext | undefined {
  return (request as AuthenticatedRequest).securityContext;
}

export function setSecurityContext(request: Request, context: SecurityContext): void {
  (request as AuthenticatedRequest).securityContext = context;
}
