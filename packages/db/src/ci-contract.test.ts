import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const workflow = readFileSync(resolve(__dirname, '../../../.github/workflows/ci.yml'), 'utf8');

describe('database CI contract', () => {
  it('requires live PostGIS integration against the supported database image', () => {
    expect(workflow).toContain('image: postgis/postgis:16-3.4');
    expect(workflow).toContain("RUN_DB_INTEGRATION: '1'");
    expect(workflow).toContain("RUN_AGENT_INTEGRATION: '1'");
    expect(workflow).toContain("RUN_API_INTEGRATION: '1'");
    expect(workflow).toContain(
      'DATABASE_URL: postgres://eagleeye:eagleeye@localhost:5432/eagleeye',
    );
  });
});
