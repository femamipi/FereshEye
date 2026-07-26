import { describe, expect, it } from 'vitest';
import { assertPrincipalState } from './runtime-principals.js';

const safeState = {
  role_name: 'runtime_login',
  can_login: true,
  inherits_roles: true,
  is_superuser: false,
  creates_database: false,
  creates_role: false,
  replicates: false,
  bypasses_rls: false,
  owns_database: false,
  has_privileged_membership: false,
  application_memberships: ['eagleeye_runtime'],
};

describe('runtime principal verification', () => {
  it('accepts the exact API membership and safe role attributes', () => {
    expect(() => assertPrincipalState('api', ['eagleeye_runtime'], safeState)).not.toThrow();
  });

  it.each([
    ['is_superuser', true],
    ['creates_database', true],
    ['creates_role', true],
    ['replicates', true],
    ['bypasses_rls', true],
    ['owns_database', true],
    ['has_privileged_membership', true],
    ['can_login', false],
    ['inherits_roles', false],
  ] as const)('rejects unsafe %s state', (attribute, value) => {
    expect(() =>
      assertPrincipalState('api', ['eagleeye_runtime'], {
        ...safeState,
        [attribute]: value,
      }),
    ).toThrow('least-privilege verification');
  });

  it('rejects missing or cross-service application memberships', () => {
    expect(() =>
      assertPrincipalState('worker', ['eagleeye_ingestion', 'eagleeye_agent'], {
        ...safeState,
        application_memberships: ['eagleeye_agent', 'eagleeye_ingestion', 'eagleeye_runtime'],
      }),
    ).toThrow('least-privilege verification');
  });
});
