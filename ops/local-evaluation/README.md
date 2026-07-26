# Local Product Evaluation

This environment is isolated from AWS and uses Keycloak in Docker for a real OIDC authorization
code flow with PKCE. All identities and property records are fictional local-development fixtures.
Generated passwords remain under `/tmp/eagleeye-local-product-evaluation` with owner-only
permissions.

## Start and sign in

Requirements: Docker Desktop, Node.js 20 or newer, npm 10 or newer, and free local ports 4000,
5173, 5432, 5672, 6379, 8080, 9200, and 18082.

```bash
./ops/local-evaluation/start.sh
./ops/local-evaluation/show-login.sh
```

Open `http://localhost:5173`, select **Continue to sign in**, and use the displayed ephemeral
credentials. The browser follows Keycloak's normal OIDC authorization code flow with PKCE. The API
validates the signed access token against Keycloak's JWKS endpoint and resolves the subject through
`auth_identities`.

Use `./ops/local-evaluation/stop.sh` to stop host application processes and local Keycloak. Use
`./ops/local-evaluation/reset.sh` to remove ephemeral credentials and logs. Reset deliberately
preserves shared Docker development volumes and reapplies the deterministic fixtures on next start.

## Product coverage

The existing dashboard, discovery search and filters, property map and detail views, leads, deals,
workflow tasks, human review, and reports are available through the acquisition-manager role.
Louisiana and California records are conspicuously fictional and local-only. The alert view is
available but a synthetic autonomous-agent alert is not fabricated.

The environment does not replace licensed MLS/public-record feeds, external maps or imagery,
production model artifacts, outbound email/webhooks, cloud object storage, or AWS observability.
Those features remain dependent on their approved external services and real staging validation.

## Safeguards and checks

`generate-config.mjs` and `start.sh` reject production, staging, CI, ECS, and AWS execution context.
The API's existing production configuration independently requires authenticated HTTPS OIDC
endpoints. No authentication bypass exists. The web client permits only authorization code with
PKCE.

```bash
node ops/local-evaluation/local-login-smoke.mjs
./ops/local-evaluation/security-checks.sh
./ops/local-evaluation/verify-protected-baseline.sh
```

The smoke script performs the same Keycloak authorization-code flow with PKCE as the web client,
then verifies API identity resolution, the web mount point, dashboard data, and
Louisiana/California discovery. Interactive browser rendering is validated manually:

1. Open the web URL in a clean browser profile.
2. Select **Continue to sign in**.
3. Sign in with `show-login.sh` credentials.
4. Confirm the acquisition overview renders.
5. Open Discovery and verify Louisiana and California filters return fictional records.
6. Open each workflow view and verify tenant-scoped data loads without authorization errors.

This local workflow does not change or complete Tasks 191 or 192.
