import { mapRawPropertyRecord } from './mapping.js';
import { resolvePropertyMatch } from './matcher.js';
import type { NormalizationCounters, NormalizationRepository } from './repository.js';

export interface NormalizationRunResult extends NormalizationCounters {
  normalizationRunId: string;
  status: 'succeeded' | 'partial' | 'already_succeeded';
}

export class NormalizationRunner {
  constructor(
    private readonly repository: NormalizationRepository,
    private readonly workerId: string,
    private readonly batchSize = 250,
    private readonly leaseSeconds = 300,
  ) {
    if (batchSize < 1 || batchSize > 1000) {
      throw new RangeError('Normalization batch size must be between 1 and 1000');
    }
    if (leaseSeconds < 3) {
      throw new RangeError('Normalization lease must be at least 3 seconds');
    }
  }

  async run(input: {
    ingestionJobId: string;
    dataSourceId: string;
    signal?: AbortSignal;
  }): Promise<NormalizationRunResult> {
    const state = await this.repository.startRun({
      ingestionJobId: input.ingestionJobId,
      dataSourceId: input.dataSourceId,
      workerId: this.workerId,
      leaseSeconds: this.leaseSeconds,
    });
    const counters: NormalizationCounters = {
      recordsRead: 0,
      recordsMatched: 0,
      recordsCreated: 0,
      recordsReview: 0,
      recordsFailed: 0,
    };
    if (!state.acquired) {
      if (state.status !== 'succeeded') {
        throw new NormalizationRunLeaseConflictError(state.runId);
      }
      return {
        normalizationRunId: state.runId,
        status: 'already_succeeded',
        ...counters,
      };
    }

    let cursor: { ingestedAt: string; rawRecordId: string } | null = null;
    const profiles = new Map<string, Awaited<ReturnType<NormalizationRepository['getProfile']>>>();
    let heartbeatError: unknown;
    let heartbeatInFlight = Promise.resolve();
    const heartbeat = setInterval(
      () => {
        heartbeatInFlight = heartbeatInFlight
          .then(() => this.repository.renewLease(state.runId, this.workerId, this.leaseSeconds))
          .catch((error: unknown) => {
            heartbeatError = error;
          });
      },
      Math.max(1_000, Math.floor((this.leaseSeconds * 1_000) / 3)),
    );
    heartbeat.unref?.();
    const assertLease = async (): Promise<void> => {
      await heartbeatInFlight;
      if (heartbeatError) throw heartbeatError;
    };
    try {
      while (true) {
        input.signal?.throwIfAborted();
        await assertLease();
        const records = await this.repository.listRawRecords(
          input.ingestionJobId,
          cursor,
          this.batchSize,
        );
        if (records.length === 0) break;
        const valid: {
          raw: (typeof records)[number];
          normalized: ReturnType<typeof mapRawPropertyRecord>;
          profile: NonNullable<Awaited<ReturnType<NormalizationRepository['getProfile']>>>;
        }[] = [];
        const failures: { raw: (typeof records)[number]; errorType: string }[] = [];
        for (const raw of records) {
          input.signal?.throwIfAborted();
          counters.recordsRead += 1;
          const profileKey = `${raw.dataSourceId}:${raw.recordType}`;
          let profile = profiles.get(profileKey);
          if (profile === undefined) {
            profile = await this.repository.getProfile(raw.dataSourceId, raw.recordType);
            profiles.set(profileKey, profile);
          }
          if (!profile) {
            throw new NormalizationProfileError(raw.dataSourceId, raw.recordType);
          }
          try {
            const normalized = mapRawPropertyRecord(raw, profile);
            valid.push({ raw, normalized, profile });
          } catch (error) {
            if (!isRecordNormalizationError(error)) {
              throw error;
            }
            counters.recordsFailed += 1;
            failures.push({ raw, errorType: classifyNormalizationError(error) });
          }
        }
        if (failures.length > 0) {
          await this.repository.markRawFailedBatch(failures);
        }
        if (valid.length > 0) {
          const candidateSets = await this.repository.findCandidatesBatch(
            valid.map((item) => item.normalized),
          );
          const persistenceItems = valid.map((item, index) => ({
            record: item.normalized,
            decision: resolvePropertyMatch(
              item.normalized,
              candidateSets[index] ?? [],
              item.profile,
            ),
          }));
          const persisted = await this.repository.persistBatch(persistenceItems);
          for (const result of persisted) {
            if (result.outcome === 'matched') counters.recordsMatched += 1;
            if (result.outcome === 'new') counters.recordsCreated += 1;
            if (result.outcome === 'review') counters.recordsReview += 1;
          }
        }
        await assertLease();
        const last = records.at(-1);
        if (!last) break;
        cursor = {
          ingestedAt: last.rawRecordIngestedAt,
          rawRecordId: last.rawRecordId,
        };
        if (records.length < this.batchSize) break;
      }
      const status = counters.recordsFailed > 0 ? 'partial' : 'succeeded';
      await this.repository.finishRun(state.runId, this.workerId, counters, status);
      return { normalizationRunId: state.runId, status, ...counters };
    } catch (error) {
      await this.repository.finishRun(
        state.runId,
        this.workerId,
        counters,
        'failed',
        classifyNormalizationError(error),
      );
      throw error;
    } finally {
      clearInterval(heartbeat);
      await heartbeatInFlight;
    }
  }
}

export function classifyNormalizationError(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[0-9A-Z]{5}$/.test(error.code)
  ) {
    return `Postgres.${error.code}`;
  }
  if (
    error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_.:-]{0,99}$/.test(error.name) &&
    error.name !== 'error'
  ) {
    return error.name;
  }
  return 'UnknownNormalizationError';
}

export class NormalizationProfileError extends Error {
  constructor(dataSourceId: string, recordType: string) {
    super(`No active normalization profile for source ${dataSourceId} and type ${recordType}`);
    this.name = 'NormalizationProfileError';
  }
}

export class NormalizationRunLeaseConflictError extends Error {
  constructor(runId: string) {
    super(`Normalization run ${runId} is currently leased by another worker`);
    this.name = 'NormalizationRunLeaseConflictError';
  }
}

function isRecordNormalizationError(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    error instanceof RangeError ||
    (error instanceof Error && error.name === 'ZodError')
  );
}
