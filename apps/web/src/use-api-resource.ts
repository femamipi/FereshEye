import { useCallback, useEffect, useState, type DependencyList } from 'react';

export interface ApiResource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload(): void;
}

export function useApiResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  dependencies: DependencyList,
): ApiResource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    load(controller.signal)
      .then((value) => setData(value))
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setError(caught instanceof Error ? caught.message : 'The request failed');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [...dependencies, generation]);

  const reload = useCallback(() => setGeneration((current) => current + 1), []);
  return { data, error, loading, reload };
}
