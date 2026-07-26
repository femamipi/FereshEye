import type { AcquisitionRunRequest, AcquisitionRunResult } from '@eagleeye/acquisition';
import type { DeliveryDisposition } from './rabbitmq.js';
import type { OrchestrationJob, OrchestrationRepository } from './repository.js';

type WorkerRepository = Pick<
  OrchestrationRepository,
  'claimJob' | 'completeJob' | 'getJob' | 'renewLease'
>;

export interface AcquisitionExecutor {
  run(request: AcquisitionRunRequest): Promise<AcquisitionRunResult>;
}

export type WorkerFailureHandler = (
  job: OrchestrationJob,
  error: unknown,
) => Promise<DeliveryDisposition>;

export class AcquisitionJobWorker {
  constructor(
    private readonly repository: WorkerRepository,
    private readonly acquisition: AcquisitionExecutor,
    private readonly workerId: string,
    private readonly leaseDurationSeconds: number,
    private readonly onFailure: WorkerFailureHandler,
  ) {}

  async process(jobId: string, signal?: AbortSignal): Promise<DeliveryDisposition> {
    const job = await this.repository.claimJob({
      jobId,
      workerId: this.workerId,
      leaseDurationSeconds: this.leaseDurationSeconds,
    });
    if (!job || !job.attemptId) {
      return this.dispositionForUnclaimed(jobId);
    }

    const leaseAbort = new AbortController();
    const runSignal = signal ? AbortSignal.any([signal, leaseAbort.signal]) : leaseAbort.signal;
    let heartbeatError: unknown;
    let heartbeatInFlight: Promise<void> | null = null;
    const heartbeat = () => {
      if (heartbeatInFlight) {
        return;
      }
      heartbeatInFlight = this.repository
        .renewLease({
          jobId: job.jobId,
          attemptId: job.attemptId as string,
          workerId: this.workerId,
          leaseDurationSeconds: this.leaseDurationSeconds,
        })
        .catch((error: unknown) => {
          heartbeatError = error;
          leaseAbort.abort(error);
        })
        .finally(() => {
          heartbeatInFlight = null;
        });
    };
    const heartbeatTimer = setInterval(
      heartbeat,
      Math.max(1_000, Math.floor((this.leaseDurationSeconds * 1_000) / 3)),
    );
    const stopHeartbeat = async () => {
      clearInterval(heartbeatTimer);
      await heartbeatInFlight;
    };

    try {
      await this.acquisition.run({
        dataSourceId: job.dataSourceId,
        streamName: job.streamName,
        jobType: job.jobType,
        orchestrationJobId: job.jobId,
        orchestrationJobAttemptId: job.attemptId,
        window: job.window,
        signal: runSignal,
      });
      await stopHeartbeat();
      if (heartbeatError) {
        throw heartbeatError;
      }
      await this.repository.completeJob({
        jobId: job.jobId,
        attemptId: job.attemptId,
        workerId: this.workerId,
      });
      return 'ack';
    } catch (error) {
      await stopHeartbeat();
      return this.onFailure(job, heartbeatError ?? error);
    }
  }

  private async dispositionForUnclaimed(jobId: string): Promise<DeliveryDisposition> {
    const existing = await this.repository.getJob(jobId);
    if (!existing || ['succeeded', 'dead_lettered', 'cancelled'].includes(existing.status)) {
      return 'ack';
    }
    if (existing.status === 'running') {
      return 'ack';
    }
    return 'requeue';
  }
}
