import type { OrchestrationJob, OrchestrationRepository } from './repository.js';

type SchedulerRepository = Pick<OrchestrationRepository, 'scheduleDueJobs'>;

export interface SchedulerMetrics {
  cycleCompleted(event: { scheduledJobs: number; occurredAt: string }): void | Promise<void>;
}

const noOpMetrics: SchedulerMetrics = {
  cycleCompleted: () => undefined,
};

export class AcquisitionScheduler {
  constructor(
    private readonly repository: SchedulerRepository,
    private readonly batchSize: number,
    private readonly metrics: SchedulerMetrics = noOpMetrics,
  ) {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
      throw new RangeError('Scheduler batch size must be an integer between 1 and 1000');
    }
  }

  async runCycle(now?: Date): Promise<OrchestrationJob[]> {
    if (now && Number.isNaN(now.getTime())) {
      throw new TypeError('Scheduler cycle time must be valid');
    }
    const occurredAt = (now ?? new Date()).toISOString();
    const jobs = await this.repository.scheduleDueJobs({
      ...(now ? { now: occurredAt } : {}),
      limit: this.batchSize,
    });
    await this.metrics.cycleCompleted({ scheduledJobs: jobs.length, occurredAt });
    return jobs;
  }
}
