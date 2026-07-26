import type {
  AcquisitionPage,
  AcquisitionWindow,
  JsonValue,
  SourceConnector,
} from './contracts.js';
import { SourceHttpError } from './http.js';
import type {
  AcquisitionRepository,
  ApprovedSource,
  IngestionJobCompletion,
} from './repository.js';

export interface AcquisitionRunRequest {
  dataSourceId: string;
  streamName: string;
  jobType?: string;
  orchestrationJobId?: string;
  orchestrationJobAttemptId?: string;
  window?: AcquisitionWindow | null;
  signal?: AbortSignal;
}

export interface AcquisitionRunResult {
  ingestionJobId: string;
  status: 'succeeded';
  pagesRead: number;
  recordsRead: number;
  recordsInserted: number;
  duplicateRecords: number;
  checkpointVersion: number;
}

export interface AcquisitionMetrics {
  pagePersisted(event: {
    dataSourceId: string;
    ingestionJobId: string;
    pageNumber: number;
    recordsRead: number;
    recordsInserted: number;
    duplicateRecords: number;
  }): void | Promise<void>;
  runCompleted(result: AcquisitionRunResult): void | Promise<void>;
  runFailed(event: {
    dataSourceId: string;
    ingestionJobId: string;
    status: 'partial' | 'failed' | 'cancelled';
    retryable: boolean;
    errorType: string;
  }): void | Promise<void>;
}

export type ConnectorFactory = (source: ApprovedSource) => SourceConnector;

type RunnerRepository = Pick<
  AcquisitionRepository,
  'finishJob' | 'getApprovedSource' | 'getCheckpoint' | 'persistPage' | 'startJob'
>;

const noOpMetrics: AcquisitionMetrics = {
  pagePersisted: () => undefined,
  runCompleted: () => undefined,
  runFailed: () => undefined,
};

export class AcquisitionRunner {
  constructor(
    private readonly repository: RunnerRepository,
    private readonly connectorFactory: ConnectorFactory,
    private readonly metrics: AcquisitionMetrics = noOpMetrics,
  ) {}

  async run(request: AcquisitionRunRequest): Promise<AcquisitionRunResult> {
    const source = await this.repository.getApprovedSource(request.dataSourceId);
    const connector = this.connectorFactory(source);
    if (connector.connectorType !== source.config.connectorType) {
      throw new TypeError(
        `Connector factory returned ${connector.connectorType} for ${source.config.connectorType}`,
      );
    }

    const checkpoint = await this.repository.getCheckpoint(
      request.dataSourceId,
      request.streamName,
    );
    if (Boolean(request.orchestrationJobId) !== Boolean(request.orchestrationJobAttemptId)) {
      throw new TypeError('Orchestration job and attempt identifiers must be provided together');
    }
    const ingestionJobId = request.orchestrationJobId
      ? await this.repository.startJob(
          request.dataSourceId,
          request.jobType ?? 'incremental',
          request.orchestrationJobId,
          request.orchestrationJobAttemptId,
        )
      : await this.repository.startJob(request.dataSourceId, request.jobType ?? 'incremental');
    const signal = request.signal ?? new AbortController().signal;
    let checkpointVersion = checkpoint?.version ?? 0;
    let pagesRead = 0;
    let recordsRead = 0;
    let recordsInserted = 0;
    let duplicateRecords = 0;
    let pendingPageRecords = 0;
    let sourceSnapshotUri: string | null = null;
    let continuationCursor: JsonValue | null = null;

    try {
      for await (const page of connector.read({
        dataSourceId: request.dataSourceId,
        checkpoint,
        maxPages: source.config.maxPagesPerRun,
        maxRecords: source.config.maxRecordsPerRun,
        window: request.window ?? null,
        signal,
      })) {
        assertRunWithinBounds(page, {
          pagesRead,
          recordsRead,
          maxPages: source.config.maxPagesPerRun,
          maxRecords: source.config.maxRecordsPerRun,
        });
        if (signal.aborted) {
          throw signal.reason ?? new Error('Acquisition run aborted');
        }

        recordsRead += page.records.length;
        pendingPageRecords = page.records.length;
        const persisted = await this.repository.persistPage({
          dataSourceId: request.dataSourceId,
          ingestionJobId,
          streamName: request.streamName,
          records: page.records,
          nextCursor: page.nextCursor,
          expectedCheckpointVersion: checkpointVersion,
        });
        checkpointVersion = persisted.checkpointVersion;
        pagesRead += 1;
        recordsInserted += persisted.inserted;
        duplicateRecords += persisted.duplicates;
        pendingPageRecords = 0;
        continuationCursor = page.nextCursor;
        sourceSnapshotUri = page.sourceSnapshotUri ?? sourceSnapshotUri;
        await emitMetric(() =>
          this.metrics.pagePersisted({
            dataSourceId: request.dataSourceId,
            ingestionJobId,
            pageNumber: pagesRead,
            recordsRead: page.records.length,
            recordsInserted: persisted.inserted,
            duplicateRecords: persisted.duplicates,
          }),
        );
      }

      if (signal.aborted) {
        throw signal.reason ?? new Error('Acquisition run aborted');
      }
      if (continuationCursor !== null) {
        throw new SourceHttpError(
          'Acquisition run reached a configured page or record limit',
          null,
          true,
        );
      }

      const completion = completionFromCounters('succeeded', {
        recordsRead,
        recordsInserted,
        duplicateRecords,
        recordsFailed: 0,
        sourceSnapshotUri,
        errorSummary: null,
      });
      await this.repository.finishJob(ingestionJobId, completion);
      const result: AcquisitionRunResult = {
        ingestionJobId,
        status: 'succeeded',
        pagesRead,
        recordsRead,
        recordsInserted,
        duplicateRecords,
        checkpointVersion,
      };
      await emitMetric(() => this.metrics.runCompleted(result));
      return result;
    } catch (error) {
      const aborted = signal.aborted;
      const status = aborted ? 'cancelled' : pagesRead > 0 ? 'partial' : 'failed';
      const summary = sanitizeError(error, aborted);
      try {
        await this.repository.finishJob(
          ingestionJobId,
          completionFromCounters(status, {
            recordsRead,
            recordsInserted,
            duplicateRecords,
            recordsFailed: pendingPageRecords,
            sourceSnapshotUri,
            errorSummary: summary,
          }),
        );
      } catch (completionError) {
        throw new AggregateError(
          [error, completionError],
          `Acquisition failed and ingestion job ${ingestionJobId} could not be finalized`,
          { cause: completionError },
        );
      }
      await emitMetric(() =>
        this.metrics.runFailed({
          dataSourceId: request.dataSourceId,
          ingestionJobId,
          status,
          retryable: summary.retryable,
          errorType: summary.type,
        }),
      );
      throw error;
    }
  }
}

function assertRunWithinBounds(
  page: AcquisitionPage,
  state: {
    pagesRead: number;
    recordsRead: number;
    maxPages: number;
    maxRecords: number;
  },
): void {
  if (state.pagesRead >= state.maxPages) {
    throw new RangeError('Connector exceeded the configured page limit');
  }
  if (state.recordsRead + page.records.length > state.maxRecords) {
    throw new RangeError('Connector exceeded the configured record limit');
  }
}

function completionFromCounters(
  status: IngestionJobCompletion['status'],
  input: {
    recordsRead: number;
    recordsInserted: number;
    duplicateRecords: number;
    recordsFailed: number;
    sourceSnapshotUri: string | null;
    errorSummary: JsonValue | null;
  },
): IngestionJobCompletion {
  return {
    status,
    recordsRead: input.recordsRead,
    recordsInserted: input.recordsInserted,
    recordsUpdated: 0,
    recordsDuplicate: input.duplicateRecords,
    recordsFailed: input.recordsFailed,
    sourceSnapshotUri: input.sourceSnapshotUri,
    errorSummary: input.errorSummary,
  };
}

async function emitMetric(callback: () => void | Promise<void>): Promise<void> {
  try {
    await callback();
  } catch {
    // Telemetry is deliberately best-effort and cannot alter acquisition state.
  }
}

function sanitizeError(
  error: unknown,
  aborted: boolean,
): { type: string; message: string; retryable: boolean; status: number | null } {
  if (error instanceof SourceHttpError) {
    return {
      type: error.name,
      message: error.message.slice(0, 500),
      retryable: error.retryable,
      status: error.status,
    };
  }
  return {
    type: aborted ? 'AbortError' : error instanceof Error ? error.name : 'UnknownError',
    message: aborted
      ? 'Acquisition run was cancelled'
      : error instanceof Error
        ? error.message.slice(0, 500)
        : 'Acquisition run failed',
    retryable: aborted,
    status: null,
  };
}
