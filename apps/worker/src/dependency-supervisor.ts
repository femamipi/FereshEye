export interface DependencyFailure {
  dependency: string;
  error: unknown;
}

interface ReadinessControl {
  setReady(ready: boolean): void;
}

export class WorkerDependencySupervisor {
  private failed = false;

  constructor(
    private readonly readiness: ReadinessControl,
    private readonly onFailure: (failure: DependencyFailure) => void,
  ) {}

  fail(dependency: string, error: unknown): void {
    if (this.failed) {
      return;
    }
    this.failed = true;
    this.readiness.setReady(false);
    this.onFailure({ dependency, error });
  }
}
