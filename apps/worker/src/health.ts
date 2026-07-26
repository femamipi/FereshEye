import { createServer, type Server } from 'node:http';

export class WorkerHealthServer {
  private ready = false;
  private server: Server | null = null;

  setReady(ready: boolean): void {
    this.ready = ready;
  }

  async listen(port: number): Promise<number> {
    if (this.server) {
      throw new Error('Worker health server is already listening');
    }
    this.server = createServer((request, response) => {
      const result = getWorkerHealthResponse(request.method, request.url, this.ready);
      response.writeHead(result.status, { 'content-type': result.contentType });
      response.end(result.body);
    });
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(port, '0.0.0.0', resolve);
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Worker health server did not bind a TCP port');
    }
    return address.port;
  }

  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

export function getWorkerHealthResponse(
  method: string | undefined,
  path: string | undefined,
  ready: boolean,
): { status: number; body: string; contentType: string } {
  const json = 'application/json';
  if (method !== 'GET') {
    return { status: 405, body: '{"status":"method_not_allowed"}', contentType: json };
  }
  if (path === '/health/live') {
    return { status: 200, body: '{"status":"ok"}', contentType: json };
  }
  if (path === '/health/ready') {
    return ready
      ? { status: 200, body: '{"status":"ready"}', contentType: json }
      : { status: 503, body: '{"status":"not_ready"}', contentType: json };
  }
  if (path === '/metrics') {
    return {
      status: 200,
      body: [
        '# HELP eagleeye_worker_up Whether the worker process is running.',
        '# TYPE eagleeye_worker_up gauge',
        'eagleeye_worker_up 1',
        '# HELP eagleeye_worker_ready Whether all worker dependencies are ready.',
        '# TYPE eagleeye_worker_ready gauge',
        `eagleeye_worker_ready ${ready ? 1 : 0}`,
        '',
      ].join('\n'),
      contentType: 'text/plain; version=0.0.4',
    };
  }
  return { status: 404, body: '{"status":"not_found"}', contentType: json };
}
