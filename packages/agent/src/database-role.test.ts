import { describe, expect, it, vi } from 'vitest';
import { assertAgentDatabaseRole } from './database-role.js';

describe('agent database role guard', () => {
  it('requires explicit agent capability membership', async () => {
    await expect(
      assertAgentDatabaseRole({
        query: vi.fn().mockResolvedValue({ rows: [{ allowed: true }] }),
      } as never),
    ).resolves.toBeUndefined();
    await expect(
      assertAgentDatabaseRole({
        query: vi.fn().mockResolvedValue({ rows: [{ allowed: false }] }),
      } as never),
    ).rejects.toThrow('eagleeye_agent');
  });
});
