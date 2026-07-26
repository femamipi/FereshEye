# Investor Web Application

The EagleEye web workspace is the authenticated operating surface for professional acquisition
teams. It provides the acquisition dashboard, property discovery and GIS views, property
intelligence detail, alert subscriptions and inbox actions, lead triage, deal progression,
workflow tasks, human investment reviews, and acquisition reporting. CSV downloads are shown only
to actors with `data:export`.

## Local Development

Configure the browser variables from the root `.env.example`, then run:

```bash
npm run dev:web
```

The default Vite address is `http://localhost:5173`. `VITE_API_BASE_URL` must identify the API
origin allowed by `CORS_ORIGINS`.

## Authentication

The app is an OIDC public client using authorization code with PKCE S256. Configure the identity
provider to allow the exact redirect URI and token-endpoint CORS origin. Do not issue or embed a
client secret. Callback state and verifier values are validated before token exchange. Short-lived
access tokens are retained in session storage and removed at local logout or expiry.

The app uses permissions returned by `/auth/me` to suppress inaccessible workflow views. This is a
usability guard only; the API remains the authorization and audit enforcement boundary.

## Mapping

MapLibre and its CSS are dynamically loaded when a map view is selected. Local development uses
OpenStreetMap raster tiles with visible attribution. Production must select a provider whose
license, capacity, privacy, and service terms support the expected traffic.

## Verification

```bash
npm run lint --workspace @eagleeye/web
npm run typecheck --workspace @eagleeye/web
npm test --workspace @eagleeye/web
npm run build --workspace @eagleeye/web
```

Tests cover API error sanitization, PKCE callback validation, session expiry, navigation and RBAC
guards, bounded discovery, optimistic workflow mutations, terminal states, and read-only completed
reviews. Reporting tests cover read-only roles, summary metrics, bounded export filters, browser
download behavior, and CSV API handling.
