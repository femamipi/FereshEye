import { Building2, LockKeyhole } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HttpInvestorApi, type InvestorApi } from './api.js';
import { accessToken, authConfiguration, useSession, type SessionState } from './auth.js';
import { AppShell, type AppView } from './components/AppShell.js';
import { ErrorState, LoadingState } from './components/States.js';
import { DashboardView } from './views/DashboardView.js';
import { DiscoveryView } from './views/DiscoveryView.js';
import { ReportsView } from './views/ReportsView.js';
import { AlertsView, DealsView, LeadsView, ReviewsView, TasksView } from './views/WorkflowViews.js';
import './styles.css';

const defaultApi = new HttpInvestorApi(
  import.meta.env.VITE_API_BASE_URL ?? window.location.origin,
  accessToken,
);
const defaultAuth = authConfiguration();
const titles: Record<AppView, string> = {
  dashboard: 'Acquisition overview',
  discovery: 'Property discovery',
  alerts: 'Opportunity alerts',
  leads: 'Lead management',
  deals: 'Deal pipeline',
  tasks: 'Workflow tasks',
  reviews: 'Human review',
  reports: 'Reporting and exports',
};

export function App({
  api = defaultApi,
  session: suppliedSession,
}: {
  api?: InvestorApi;
  session?: SessionState;
}) {
  const liveSession = useSession(api, defaultAuth);
  const session = suppliedSession ?? liveSession;
  const [view, setView] = useState<AppView>(() => viewFromHash(window.location.hash));

  useEffect(() => {
    const sync = () => setView(viewFromHash(window.location.hash));
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const navigate = (next: AppView) => {
    window.history.pushState({}, '', `#/${next}`);
    setView(next);
  };

  if (session.status === 'loading') return <SessionLoading />;
  if (session.status === 'anonymous' || session.status === 'error') {
    return (
      <SignIn
        error={session.error}
        login={() => {
          void session.login();
        }}
      />
    );
  }
  const actor = session.actor!;
  const mayReadWorkflow = actor.permissions.includes('deals:read');
  const workflowProtected = view === 'dashboard' || workflowView(view);
  const content =
    workflowProtected && !mayReadWorkflow ? (
      <ErrorState
        message="Your role does not grant workflow access."
        retry={() => navigate('discovery')}
      />
    ) : (
      <View api={api} view={view} navigate={navigate} permissions={actor.permissions} />
    );
  return (
    <AppShell
      actor={actor}
      view={view}
      title={titles[view]}
      onNavigate={navigate}
      onLogout={session.logout}
    >
      {content}
    </AppShell>
  );
}

function View({
  api,
  view,
  navigate,
  permissions,
}: {
  api: InvestorApi;
  view: AppView;
  navigate(view: AppView): void;
  permissions: string[];
}) {
  const mayWriteDeals = permissions.includes('deals:write');
  const mayReviewProperties = permissions.includes('properties:review');
  switch (view) {
    case 'dashboard':
      return <DashboardView api={api} onNavigate={navigate} />;
    case 'discovery':
      return <DiscoveryView api={api} />;
    case 'alerts':
      return <AlertsView api={api} canWrite={mayWriteDeals} />;
    case 'leads':
      return <LeadsView api={api} canWrite={mayWriteDeals} />;
    case 'deals':
      return <DealsView api={api} canWrite={mayWriteDeals} />;
    case 'tasks':
      return <TasksView api={api} canWrite={mayWriteDeals} />;
    case 'reviews':
      return <ReviewsView api={api} canReview={mayReviewProperties} />;
    case 'reports':
      return <ReportsView api={api} canExport={permissions.includes('data:export')} />;
  }
}

function SessionLoading() {
  return (
    <main className="session-screen">
      <LoadingState label="Verifying secure session" />
    </main>
  );
}

function SignIn({ error, login }: { error: string | null; login(): void }) {
  return (
    <main className="session-screen">
      <section className="sign-in-panel" aria-labelledby="sign-in-title">
        <div className="sign-in-brand">
          <span className="brand-mark">
            <Building2 size={21} />
          </span>
          <strong>EagleEye</strong>
        </div>
        <LockKeyhole size={28} aria-hidden="true" />
        <h1 id="sign-in-title">Investor workspace</h1>
        <p>Sign in with your organization identity to continue.</p>
        {error && (
          <p className="inline-notice error" role="alert">
            {error}
          </p>
        )}
        <button className="primary-button wide" type="button" onClick={login}>
          Continue to sign in
        </button>
      </section>
    </main>
  );
}

function workflowView(view: AppView): boolean {
  return ['alerts', 'leads', 'deals', 'tasks', 'reviews', 'reports'].includes(view);
}

function viewFromHash(hash: string): AppView {
  const candidate = hash.replace(/^#\/?/, '') as AppView;
  return candidate in titles ? candidate : 'dashboard';
}
