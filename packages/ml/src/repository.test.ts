import { describe, expect, it, vi } from 'vitest';
import { PostgresMlRepository } from './repository.js';

describe('Postgres ML repository', () => {
  it('maps bounded prediction claims into verified artifact registrations', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          prediction_request_id: '10000000-0000-4000-8000-000000000001',
          property_id: '20000000-0000-4000-8000-000000000001',
          prediction_type: 'arv',
          model_version_id: '30000000-0000-4000-8000-000000000001',
          feature_snapshot_id: '40000000-0000-4000-8000-000000000001',
          generation: '3',
          features: { building_sqft: 1000 },
          artifact_uri: 's3://models/arv.json',
          artifact_sha256: 'a'.repeat(64),
          artifact_size_bytes: 100,
          runtime_kind: 'safe_linear_v1',
          feature_set_name: 'property_core',
          feature_set_version: '1.0.0',
        },
      ],
    });
    const repository = new PostgresMlRepository({ query } as never);
    const claims = await repository.claim('worker-1', 25, 120);
    expect(claims[0]).toMatchObject({
      generation: 3,
      registration: {
        predictionType: 'arv',
        artifactSizeBytes: 100,
      },
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('claim_ml_prediction_requests'), [
      'worker-1',
      25,
      120,
    ]);
  });
});
