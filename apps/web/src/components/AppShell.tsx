import {
  Bell,
  Binoculars,
  BriefcaseBusiness,
  Building2,
  CheckSquare,
  ChevronLeft,
  ClipboardCheck,
  LayoutDashboard,
  FileBarChart,
  LogOut,
  Menu,
  Users,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { AuthenticatedActorResponse } from '@eagleeye/shared';

export type AppView =
  'dashboard' | 'discovery' | 'alerts' | 'leads' | 'deals' | 'tasks' | 'reviews' | 'reports';

const navigation: Array<{
  view: AppView;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { view: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { view: 'discovery', label: 'Discovery', icon: Binoculars },
  { view: 'alerts', label: 'Alerts', icon: Bell },
  { view: 'leads', label: 'Leads', icon: Users },
  { view: 'deals', label: 'Deals', icon: BriefcaseBusiness },
  { view: 'tasks', label: 'Tasks', icon: CheckSquare },
  { view: 'reviews', label: 'Reviews', icon: ClipboardCheck },
  { view: 'reports', label: 'Reports', icon: FileBarChart },
];

export function AppShell({
  actor,
  view,
  title,
  onNavigate,
  onLogout,
  children,
}: {
  actor: AuthenticatedActorResponse;
  view: AppView;
  title: string;
  onNavigate(view: AppView): void;
  onLogout(): void;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="workspace-shell">
      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Building2 size={19} />
          </span>
          <div>
            <strong>EagleEye</strong>
            <span>Acquisition desk</span>
          </div>
          <button
            className="icon-button mobile-only"
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Primary navigation">
          {navigation
            .filter((item) => mayNavigate(actor, item.view))
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.view}
                  className={view === item.view ? 'nav-item active' : 'nav-item'}
                  type="button"
                  onClick={() => {
                    onNavigate(item.view);
                    setMobileOpen(false);
                  }}
                >
                  <Icon size={17} aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
        </nav>
        <div className="account">
          <span className="avatar" aria-hidden="true">
            {initials(actor.displayName)}
          </span>
          <div>
            <strong>{actor.displayName}</strong>
            <span>Investor workspace</span>
          </div>
          <button className="icon-button" type="button" onClick={onLogout} aria-label="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      {mobileOpen && (
        <button
          className="sidebar-scrim"
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <button
            className="icon-button mobile-only"
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={19} />
          </button>
          <div>
            <span className="breadcrumb">Investor workspace</span>
            <h1>{title}</h1>
          </div>
          <div className="topbar-actions">
            {view !== 'dashboard' && (
              <button
                className="quiet-button"
                type="button"
                onClick={() => onNavigate('dashboard')}
              >
                <ChevronLeft size={16} />
                Overview
              </button>
            )}
          </div>
        </header>
        <main className="workspace-content">{children}</main>
      </div>
    </div>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function mayNavigate(actor: AuthenticatedActorResponse, view: AppView): boolean {
  if (view === 'discovery') return actor.permissions.includes('properties:read');
  return actor.permissions.includes('deals:read');
}
