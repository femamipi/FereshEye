import http from 'k6/http';
import { check, group } from 'k6';

const apiUrl = requiredUrl('API_BASE_URL');
const webUrl = requiredUrl('WEB_BASE_URL');
const smokeOnly = __ENV.SMOKE_ONLY === 'true';
const accessToken = __ENV.ACCESS_TOKEN ?? '';

if (!smokeOnly && accessToken.length < 20) {
  throw new Error('ACCESS_TOKEN is required for staging acceptance');
}

const availability = Number(__ENV.MIN_AVAILABILITY ?? '0.999');
const maximumFailureRate = (1 - availability).toFixed(6);
const p95Milliseconds = Number(__ENV.MAX_P95_MS ?? '1000');
const virtualUsers = boundedInteger(__ENV.K6_VUS ?? '25', 1, 200, 'K6_VUS');
const duration = __ENV.K6_DURATION ?? '2m';

export const options = {
  scenarios: smokeOnly
    ? {
        local_smoke: {
          executor: 'shared-iterations',
          vus: 1,
          iterations: 1,
        },
      }
    : {
        authenticated_reads: {
          executor: 'constant-vus',
          vus: virtualUsers,
          duration,
          gracefulStop: '30s',
        },
      },
  thresholds: smokeOnly
    ? {
        checks: ['rate==1'],
        http_req_failed: ['rate==0'],
      }
    : {
        checks: [`rate>=${availability}`],
        http_req_failed: [`rate<=${maximumFailureRate}`],
        'http_req_duration{name:authenticated_read}': [`p(95)<${p95Milliseconds}`],
      },
};

export function setup() {
  const web = http.get(`${webUrl}/`, {
    redirects: 0,
    tags: { name: 'web_entry' },
  });
  const live = http.get(`${apiUrl}/health/live`, {
    tags: { name: 'api_liveness' },
  });
  const ready = http.get(`${apiUrl}/health/ready`, {
    tags: { name: 'api_readiness' },
  });

  const passed = check(web, {
    'web entry is available': (response) => response.status === 200,
    'web CSP is present': (response) =>
      smokeOnly || Boolean(response.headers['Content-Security-Policy']),
    'web HSTS is present': (response) =>
      smokeOnly || Boolean(response.headers['Strict-Transport-Security']),
  });
  const apiPassed = check(live, {
    'API is live': (response) => response.status === 200,
    'liveness is not cacheable': (response) =>
      response.headers['Cache-Control']?.includes('no-store') ?? false,
  });
  const readyPassed = check(ready, {
    'API dependencies are ready': (response) => response.status === 200,
    'readiness is not cacheable': (response) =>
      response.headers['Cache-Control']?.includes('no-store') ?? false,
  });

  if (!passed || !apiPassed || !readyPassed) {
    throw new Error('staging preflight failed');
  }
}

export default function () {
  if (smokeOnly) {
    group('local smoke', () => {
      const web = http.get(`${webUrl}/`, { tags: { name: 'web_entry' } });
      check(web, { 'web smoke succeeds': (response) => response.status === 200 });
      const live = http.get(`${apiUrl}/health/live`, { tags: { name: 'api_liveness' } });
      check(live, { 'API smoke succeeds': (response) => response.status === 200 });
    });
    return;
  }

  const parameters = {
    headers: { Authorization: `Bearer ${accessToken}` },
    tags: { name: 'authenticated_read' },
  };
  const responses = http.batch([
    ['GET', `${apiUrl}/auth/me`, null, parameters],
    ['GET', `${apiUrl}/v1/properties/search?stateCode=LA&limit=25`, null, parameters],
    ['GET', `${apiUrl}/v1/reports/acquisition-summary`, null, parameters],
  ]);

  check(responses[0], { 'identity context succeeds': (response) => response.status === 200 });
  check(responses[1], { 'property discovery succeeds': (response) => response.status === 200 });
  check(responses[2], { 'acquisition summary succeeds': (response) => response.status === 200 });
}

export function handleSummary(data) {
  return {
    '/evidence/k6-summary.json': JSON.stringify(data, null, 2),
    stdout: `staging load validation complete: ${data.metrics.checks?.values?.passes ?? 0} checks passed\n`,
  };
}

function requiredUrl(name) {
  const value = __ENV[name];
  if (!value) throw new Error(`${name} is required`);
  const parsed = /^(https?):\/\/([^/?#:@]+)(?::([0-9]{1,5}))?(?:\/)?$/.exec(value);
  if (!parsed) throw new Error(`${name} must be an origin without credentials, query, or fragment`);
  const protocol = `${parsed[1].toLowerCase()}:`;
  const hostname = parsed[2].toLowerCase();
  const port = parsed[3] ? Number(parsed[3]) : null;
  if (port !== null && (port < 1 || port > 65535)) {
    throw new Error(`${name} contains an invalid port`);
  }
  const localHttp =
    __ENV.ALLOW_HTTP_LOCAL === 'true' &&
    ['localhost', '127.0.0.1', 'host.docker.internal'].includes(hostname);
  if (protocol !== 'https:' && !localHttp) {
    throw new Error(`${name} must use HTTPS`);
  }
  return value.replace(/\/+$/, '');
}

function boundedInteger(value, minimum, maximum, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return parsed;
}
