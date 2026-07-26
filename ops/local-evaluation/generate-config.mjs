import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const runtimeDir =
  process.env.LOCAL_EVAL_RUNTIME_DIR ??
  join(process.env.TMPDIR ?? '/tmp', 'eagleeye-local-product-evaluation');
assertLocalOnly(process.env);
await mkdir(join(runtimeDir, 'logs'), { recursive: true, mode: 0o700 });

const envPath = join(runtimeDir, 'runtime.env');
let values;
try {
  values = parseEnvironment(await readFile(envPath, 'utf8'));
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
  values = createValues();
  await writeFile(envPath, serializeEnvironment(values), { mode: 0o600 });
}

validateValues(values);
await writeFile(
  join(runtimeDir, 'keycloak.env'),
  serializeEnvironment({
    KC_BOOTSTRAP_ADMIN_USERNAME: 'local-evaluation-admin',
    KC_BOOTSTRAP_ADMIN_PASSWORD: values.LOCAL_EVAL_KEYCLOAK_ADMIN_PASSWORD,
  }),
  { mode: 0o600 },
);
await writeFile(join(runtimeDir, 'realm.json'), JSON.stringify(createRealm(values), null, 2), {
  mode: 0o600,
});
await chmod(runtimeDir, 0o700);
await chmod(envPath, 0o600);
process.stdout.write(`${runtimeDir}\n`);

function assertLocalOnly(environment) {
  const forbidden = [
    environment.NODE_ENV === 'production',
    environment.CI === 'true',
    Boolean(environment.AWS_EXECUTION_ENV),
    Boolean(environment.ECS_CONTAINER_METADATA_URI),
    Boolean(environment.ECS_CONTAINER_METADATA_URI_V4),
    /^(staging|production)$/i.test(environment.APP_ENV ?? ''),
    /^(staging|production)$/i.test(environment.DEPLOYMENT_ENVIRONMENT ?? ''),
    /staging|prod(uction)?/i.test(environment.AUTH_ISSUER_URL ?? ''),
    /staging|prod(uction)?/i.test(environment.VITE_OIDC_AUTHORIZATION_URL ?? ''),
  ];
  if (forbidden.some(Boolean)) {
    throw new Error(
      'Local product evaluation is disabled in production, staging, CI, ECS, and AWS.',
    );
  }
}

function createValues() {
  return {
    LOCAL_EVAL_API_DB_PASSWORD: secret(),
    LOCAL_EVAL_WORKER_DB_PASSWORD: secret(),
    LOCAL_EVAL_SEARCH_DB_PASSWORD: secret(),
    LOCAL_EVAL_SEARCH_CURSOR_SECRET: secret(48),
    LOCAL_EVAL_KEYCLOAK_ADMIN_PASSWORD: secret(),
    LOCAL_EVAL_USER_PASSWORD: secret(),
  };
}

function validateValues(values) {
  for (const name of [
    'LOCAL_EVAL_API_DB_PASSWORD',
    'LOCAL_EVAL_WORKER_DB_PASSWORD',
    'LOCAL_EVAL_SEARCH_DB_PASSWORD',
    'LOCAL_EVAL_SEARCH_CURSOR_SECRET',
    'LOCAL_EVAL_KEYCLOAK_ADMIN_PASSWORD',
    'LOCAL_EVAL_USER_PASSWORD',
  ]) {
    if (!values[name] || values[name].length < 32) {
      throw new Error(`Generated local configuration is incomplete: ${name}`);
    }
  }
}

function createRealm(values) {
  return {
    realm: 'eagleeye-local',
    enabled: true,
    displayName: 'EagleEye Local Evaluation',
    registrationAllowed: false,
    resetPasswordAllowed: false,
    loginWithEmailAllowed: true,
    sslRequired: 'none',
    clients: [
      {
        clientId: 'eagleeye-web',
        name: 'EagleEye local web client',
        enabled: true,
        publicClient: true,
        standardFlowEnabled: true,
        directAccessGrantsEnabled: false,
        redirectUris: ['http://localhost:5173/*'],
        webOrigins: ['http://localhost:5173'],
        attributes: {
          'pkce.code.challenge.method': 'S256',
          'post.logout.redirect.uris': 'http://localhost:5173/*',
        },
        protocolMappers: [
          {
            name: 'eagleeye-api-audience',
            protocol: 'openid-connect',
            protocolMapper: 'oidc-audience-mapper',
            consentRequired: false,
            config: {
              'included.client.audience': 'eagleeye-api',
              'access.token.claim': 'true',
              'id.token.claim': 'false',
            },
          },
        ],
      },
    ],
    users: [
      {
        id: '25000000-0000-4000-8000-000000000001',
        username: 'analyst@eagleeye.local',
        email: 'analyst@eagleeye.local',
        firstName: 'Local',
        lastName: 'Evaluation Analyst',
        enabled: true,
        emailVerified: true,
        requiredActions: [],
        attributes: { fixture_classification: ['LOCAL_DEVELOPMENT_ONLY'] },
        credentials: [
          {
            type: 'password',
            value: values.LOCAL_EVAL_USER_PASSWORD,
            temporary: false,
          },
        ],
      },
    ],
  };
}

function secret(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

function parseEnvironment(content) {
  return Object.fromEntries(
    content
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => {
        const separator = line.indexOf('=');
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

function serializeEnvironment(values) {
  return `${Object.entries(values)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n')}\n`;
}
