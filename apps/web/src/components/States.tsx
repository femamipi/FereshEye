import { AlertTriangle, Inbox, LoaderCircle, RefreshCw } from 'lucide-react';

export function LoadingState({ label = 'Loading workspace' }: { label?: string }) {
  return (
    <div className="state-panel" role="status">
      <LoaderCircle className="spin" size={20} />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry(): void }) {
  return (
    <div className="state-panel error-state" role="alert">
      <AlertTriangle size={20} />
      <div>
        <strong>Unable to load this view</strong>
        <span>{message}</span>
      </div>
      <button className="quiet-button" type="button" onClick={retry}>
        <RefreshCw size={15} />
        Retry
      </button>
    </div>
  );
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="state-panel empty-state">
      <Inbox size={21} />
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
    </div>
  );
}

export function InlineNotice({ kind, children }: { kind: 'success' | 'error'; children: string }) {
  return (
    <p className={`inline-notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}
