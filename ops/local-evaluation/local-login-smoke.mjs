import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const runtimeDir =
  process.env.LOCAL_EVAL_RUNTIME_DIR ??
  join(process.env.TMPDIR ?? '/tmp', 'eagleeye-local-product-evaluation');
const values = Object.fromEntries(
  (await readFile(join(runtimeDir, 'runtime.env'), 'utf8'))
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const separator = line.indexOf('=');
      return [line.slice(0, separator), line.slice(separator + 1)];
    }),
);

const discovery = await expectJson(
  'OIDC discovery',
  'http://localhost:8080/realms/eagleeye-local/.well-known/openid-configuration',
);
if (discovery.issuer !== 'http://localhost:8080/realms/eagleeye-local') {
  throw new Error('Local OIDC issuer does not match the API trust configuration.');
}

const tokenResponse = await completePkceLogin(values.LOCAL_EVAL_USER_PASSWORD);
if (!tokenResponse.ok) {
  throw new Error(`Local OIDC PKCE token exchange failed with HTTP ${tokenResponse.status}.`);
}
const tokenPayload = await tokenResponse.json();
if (!tokenPayload.access_token) throw new Error('Local OIDC test login returned no access token.');
const authorization = { authorization: `Bearer ${tokenPayload.access_token}` };

const web = await fetch('http://localhost:5173');
if (!web.ok || !(await web.text()).includes('id="root"')) {
  throw new Error('The web root did not render its application mount point.');
}
const api = await expectJson('API health', 'http://localhost:4000/health/ready');
if (api.status !== 'ready') throw new Error('API readiness did not report ready.');
const actor = await expectJson('Authenticated identity', 'http://localhost:4000/auth/me', {
  headers: authorization,
});
if (actor.actorId !== '21000000-0000-4000-8000-000000000001') {
  throw new Error('OIDC subject did not resolve to the fictional local analyst.');
}
await expectJson('Dashboard summary', 'http://localhost:4000/v1/reports/acquisition-summary', {
  headers: authorization,
});
const fixturePropertyIds = [];
for (const stateCode of ['LA', 'CA']) {
  const properties = await expectJson(
    `${stateCode} property discovery`,
    `http://localhost:4000/v1/properties/search?stateCode=${stateCode}&limit=10`,
    { headers: authorization },
  );
  if (!Array.isArray(properties.data) || properties.data.length === 0) {
    throw new Error(`${stateCode} property discovery returned no local fixtures.`);
  }
  fixturePropertyIds.push(properties.data[0].property.propertyId);
}
for (const propertyId of fixturePropertyIds) {
  for (const path of [
    `/v1/properties/${propertyId}`,
    `/v1/properties/${propertyId}/scores/latest`,
    `/v1/properties/${propertyId}/risk-assessments`,
    `/v1/properties/${propertyId}/valuations`,
    `/v1/properties/${propertyId}/spatial-context`,
  ]) {
    await expectJson(`Property analysis ${path}`, `http://localhost:4000${path}`, {
      headers: authorization,
    });
  }
}
for (const bounds of [
  'minLongitude=-90.5&minLatitude=29.5&maxLongitude=-89.5&maxLatitude=30.5',
  'minLongitude=-118.8&minLatitude=33.7&maxLongitude=-117.8&maxLatitude=34.7',
]) {
  await expectJson(
    'Property map data',
    `http://localhost:4000/v1/map/properties?${bounds}&limit=10`,
    { headers: authorization },
  );
}
for (const path of [
  '/v1/alerts?limit=50',
  '/v1/leads?limit=50',
  '/v1/deals?limit=50',
  '/v1/workflow-tasks?limit=50',
  '/v1/investment-reviews?limit=50',
]) {
  await expectJson(`Workflow collection ${path}`, `http://localhost:4000${path}`, {
    headers: authorization,
  });
}

process.stdout.write(
  'Local OIDC login, dashboard, LA/CA discovery, analysis, map, and workflow checks passed.\n',
);

async function expectJson(name, url, init) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${name} failed with HTTP ${response.status}.`);
  return response.json();
}

async function completePkceLogin(password) {
  const redirectUri = 'http://localhost:5173';
  const verifier = randomBytes(64).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(32).toString('base64url');
  const authorization = new URL(
    'http://localhost:8080/realms/eagleeye-local/protocol/openid-connect/auth',
  );
  authorization.search = new URLSearchParams({
    response_type: 'code',
    client_id: 'eagleeye-web',
    redirect_uri: redirectUri,
    scope: 'openid profile email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  const cookies = new Map();
  const loginPage = await fetch(authorization, { redirect: 'manual' });
  captureCookies(loginPage, cookies);
  if (!loginPage.ok) throw new Error(`OIDC authorization failed with HTTP ${loginPage.status}.`);
  const loginHtml = await loginPage.text();
  const formAction = loginHtml.match(/<form[^>]+action="([^"]+)"/i)?.[1];
  if (!formAction) throw new Error('OIDC login form was not present.');

  let response = await fetch(decodeHtml(formAction), {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      cookie: serializeCookies(cookies),
    },
    body: new URLSearchParams({
      username: 'analyst@eagleeye.local',
      password,
      credentialId: '',
    }),
  });
  captureCookies(response, cookies);

  let callback;
  for (let redirectCount = 0; redirectCount < 5; redirectCount += 1) {
    const location = response.headers.get('location');
    if (!location) break;
    const target = new URL(location, authorization);
    if (target.origin === 'http://localhost:5173') {
      callback = target;
      break;
    }
    response = await fetch(target, {
      redirect: 'manual',
      headers: { cookie: serializeCookies(cookies) },
    });
    captureCookies(response, cookies);
  }

  const code = callback?.searchParams.get('code');
  if (!code || callback?.searchParams.get('state') !== state) {
    throw new Error('OIDC authorization callback did not contain a valid code and state.');
  }

  return fetch('http://localhost:8080/realms/eagleeye-local/protocol/openid-connect/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: 'eagleeye-web',
      redirect_uri: redirectUri,
      code,
      code_verifier: verifier,
    }),
  });
}

function captureCookies(response, cookies) {
  const setCookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
  for (const value of setCookies) {
    const [pair] = value.split(';', 1);
    const separator = pair.indexOf('=');
    if (separator > 0) cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
}

function serializeCookies(cookies) {
  return [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
}

function decodeHtml(value) {
  return value.replaceAll('&amp;', '&').replaceAll('&#x3D;', '=');
}
