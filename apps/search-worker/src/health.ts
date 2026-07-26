import { createServer, type Server } from 'node:http';

export class SearchWorkerHealthServer {
  private ready = false;
  private server: Server | null = null;

  public setReady(ready: boolean): void {
    this.ready = ready;
  }

  public async listen(port: number): Promise<number> {
    this.server = createServer((request, response) => {
      const path = request.url;
      const method = request.method;
      if (method === 'GET' && path === '/metrics') {
        response.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
        response.end(
          [
            '# HELP eagleeye_worker_up Whether the worker process is running.',
            '# TYPE eagleeye_worker_up gauge',
            'eagleeye_worker_up 1',
            '# HELP eagleeye_worker_ready Whether all worker dependencies are ready.',
            '# TYPE eagleeye_worker_ready gauge',
            `eagleeye_worker_ready ${this.ready ? 1 : 0}`,
            '',
          ].join('\n'),
        );
        return;
      }
      const status =
        method !== 'GET'
          ? 405
          : path === '/health/live'
            ? 200
            : path === '/health/ready'
              ? this.ready
                ? 200
                : 503
              : 404;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          status:
            status === 200
              ? path === '/health/ready'
                ? 'ready'
                : 'ok'
              : status === 503
                ? 'not_ready'
                : status === 405
                  ? 'method_not_allowed'
                  : 'not_found',
        }),
      );
    });
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '0.0.0.0', resolve);
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Search worker health server did not bind a TCP port');
    }
    return address.port;
  }

  public async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}
