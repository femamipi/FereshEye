import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AuthenticatedActorResponse } from '@eagleeye/shared';
import type { InvestorApi } from './api.js';

const ACCESS_TOKEN = 'eagleeye.access_token';
const ACCESS_TOKEN_EXPIRES = 'eagleeye.access_token_expires';
const PKCE_VERIFIER = 'eagleeye.pkce_verifier';
const OIDC_STATE = 'eagleeye.oidc_state';

export interface AuthConfiguration {
  authorizationUrl: string;
  tokenUrl: string;
  clientId: string;
  redirectUri: string;
  scope: string;
}

export interface SessionState {
  status: 'loading' | 'anonymous' | 'authenticated' | 'error';
  actor: AuthenticatedActorResponse | null;
  error: string | null;
  login(): Promise<void>;
  logout(): void;
}

export function accessToken(): string | null {
  const expiresAt = Number(sessionStorage.getItem(ACCESS_TOKEN_EXPIRES) ?? 0);
  if (!expiresAt || Date.now() >= expiresAt) {
    sessionStorage.removeItem(ACCESS_TOKEN);
    sessionStorage.removeItem(ACCESS_TOKEN_EXPIRES);
    return null;
  }
  return sessionStorage.getItem(ACCESS_TOKEN);
}

export function authConfiguration(): AuthConfiguration | null {
  const authorizationUrl = import.meta.env.VITE_OIDC_AUTHORIZATION_URL;
  const tokenUrl = import.meta.env.VITE_OIDC_TOKEN_URL;
  const clientId = import.meta.env.VITE_OIDC_CLIENT_ID;
  if (!authorizationUrl || !tokenUrl || !clientId) return null;
  return {
    authorizationUrl,
    tokenUrl,
    clientId,
    redirectUri: import.meta.env.VITE_OIDC_REDIRECT_URI ?? window.location.origin,
    scope: import.meta.env.VITE_OIDC_SCOPE ?? 'openid profile email',
  };
}

export function useSession(api: InvestorApi, config: AuthConfiguration | null): SessionState {
  const [status, setStatus] = useState<SessionState['status']>('loading');
  const [actor, setActor] = useState<AuthenticatedActorResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (config && new URL(window.location.href).searchParams.has('code')) {
          await completeLogin(config);
        }
        if (!accessToken()) {
          if (active) setStatus('anonymous');
          return;
        }
        const current = await api.currentActor();
        if (active) {
          setActor(current);
          setStatus('authenticated');
        }
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : 'Authentication failed');
          setStatus('error');
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [api, config]);

  const login = useCallback(async () => {
    if (!config) {
      setError('OIDC is not configured for this environment');
      setStatus('error');
      return;
    }
    await beginLogin(config);
  }, [config]);

  const logout = useCallback(() => {
    sessionStorage.removeItem(ACCESS_TOKEN);
    sessionStorage.removeItem(ACCESS_TOKEN_EXPIRES);
    setActor(null);
    setError(null);
    setStatus('anonymous');
  }, []);

  return useMemo(
    () => ({ status, actor, error, login, logout }),
    [status, actor, error, login, logout],
  );
}

async function beginLogin(config: AuthConfiguration): Promise<void> {
  const verifier = randomBase64Url(64);
  const state = randomBase64Url(32);
  const challenge = base64Url(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  );
  sessionStorage.setItem(PKCE_VERIFIER, verifier);
  sessionStorage.setItem(OIDC_STATE, state);
  const target = new URL(config.authorizationUrl);
  target.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: config.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  window.location.assign(target);
}

async function completeLogin(config: AuthConfiguration): Promise<void> {
  const current = new URL(window.location.href);
  const code = current.searchParams.get('code');
  const returnedState = current.searchParams.get('state');
  const verifier = sessionStorage.getItem(PKCE_VERIFIER);
  const expectedState = sessionStorage.getItem(OIDC_STATE);
  if (!code || !verifier || !expectedState || returnedState !== expectedState) {
    throw new Error('OIDC callback validation failed');
  }
  const response = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      code,
      code_verifier: verifier,
    }),
  });
  if (!response.ok) throw new Error('OIDC token exchange failed');
  const payload = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!payload.access_token || !payload.expires_in || payload.expires_in <= 0) {
    throw new Error('OIDC token response is invalid');
  }
  sessionStorage.setItem(ACCESS_TOKEN, payload.access_token);
  sessionStorage.setItem(
    ACCESS_TOKEN_EXPIRES,
    String(Date.now() + payload.expires_in * 1000 - 30_000),
  );
  sessionStorage.removeItem(PKCE_VERIFIER);
  sessionStorage.removeItem(OIDC_STATE);
  current.searchParams.delete('code');
  current.searchParams.delete('state');
  current.searchParams.delete('session_state');
  window.history.replaceState({}, '', `${current.pathname}${current.search}${current.hash}`);
}

function randomBase64Url(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return base64Url(bytes);
}

function base64Url(value: ArrayBuffer | Uint8Array): string {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
