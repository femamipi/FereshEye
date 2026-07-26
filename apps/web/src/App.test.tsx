import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App.js';
import { anonymousSession, authenticatedSession, fakeApi } from './test/fakes.js';

describe('investor application shell', () => {
  it('loads the authenticated dashboard and navigates to workflow views', async () => {
    const api = fakeApi();
    render(<App api={api} session={authenticatedSession()} />);

    expect(await screen.findByRole('heading', { name: 'Acquisition overview' })).toBeTruthy();
    expect(screen.getByText('Unread alerts')).toBeTruthy();
    expect(api.listAlerts).toHaveBeenCalledWith('unread', expect.any(AbortSignal));

    fireEvent.click(screen.getByRole('button', { name: 'Alerts' }));
    expect(await screen.findByRole('heading', { name: 'Opportunity alerts' })).toBeTruthy();
    expect(screen.getByText('Inbox is clear')).toBeTruthy();
  });

  it('blocks workflow views when the actor lacks deal read permission', async () => {
    window.location.hash = '#/leads';
    render(
      <App
        api={fakeApi()}
        session={authenticatedSession({
          permissions: ['properties:read'],
        })}
      />,
    );

    expect(await screen.findByText('Your role does not grant workflow access.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Leads' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Discovery' })).toBeTruthy();
  });

  it('shows the OIDC entry screen for an anonymous session', () => {
    render(<App api={fakeApi()} session={anonymousSession()} />);
    expect(screen.getByRole('heading', { name: 'Investor workspace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue to sign in' })).toBeTruthy();
  });
});
