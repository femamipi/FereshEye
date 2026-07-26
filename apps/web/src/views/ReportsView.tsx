import { Download, FileBarChart, RefreshCw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { InvestorApi } from '../api.js';
import { ErrorState, InlineNotice, LoadingState } from '../components/States.js';
import { useApiResource } from '../use-api-resource.js';

export function ReportsView({ api, canExport }: { api: InvestorApi; canExport: boolean }) {
  const resource = useApiResource((signal) => api.getAcquisitionSummary(signal), [api]);
  const [stateCode, setStateCode] = useState<'ALL' | 'LA' | 'CA'>('ALL');
  const [minScore, setMinScore] = useState('70');
  const [pending, setPending] = useState<'opportunities' | 'deals' | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const download = async (kind: 'opportunities' | 'deals') => {
    setPending(kind);
    setNotice(null);
    try {
      const query = new URLSearchParams({ limit: '1000' });
      if (stateCode !== 'ALL') query.set('stateCode', stateCode);
      if (kind === 'opportunities' && minScore) query.set('minScore', minScore);
      const blob = await api.exportCsv(kind, query);
      saveBlob(blob, `eagleeye-${kind}.csv`);
      setNotice({ kind: 'success', text: `${title(kind)} export prepared.` });
    } catch (caught) {
      setNotice({
        kind: 'error',
        text: caught instanceof Error ? caught.message : 'Export failed',
      });
    } finally {
      setPending(null);
    }
  };

  if (resource.loading && !resource.data)
    return <LoadingState label="Loading acquisition report" />;
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} retry={resource.reload} />;

  const summary = resource.data!.data;
  return (
    <div className="view-stack">
      {notice && <InlineNotice kind={notice.kind}>{notice.text}</InlineNotice>}
      <section className="workflow-heading">
        <div>
          <span className="section-kicker">Portfolio intelligence</span>
          <h2>Acquisition performance</h2>
        </div>
        <div className="workflow-heading-actions">
          <span className="count-label">
            As of {new Date(summary.generatedAt).toLocaleString()}
          </span>
          <button className="icon-button" type="button" onClick={resource.reload} title="Refresh">
            <RefreshCw size={16} />
            <span className="sr-only">Refresh report</span>
          </button>
        </div>
      </section>

      <section className="report-metrics" aria-label="Acquisition report metrics">
        <ReportMetric label="Lead conversion" value={percent(summary.conversionRate)} />
        <ReportMetric label="Closed-deal win rate" value={percent(summary.winRate)} />
        <ReportMetric
          label="Active offer exposure"
          value={money(summary.deals.activeTargetOfferTotal)}
        />
        <ReportMetric label="Acquired value" value={money(summary.deals.acquiredPriceTotal)} />
      </section>

      <section className="report-grid">
        <div className="content-section">
          <div className="section-heading">
            <div>
              <span className="section-kicker">Pipeline</span>
              <h2>Lead and deal outcomes</h2>
            </div>
            <FileBarChart size={20} />
          </div>
          <div className="report-bars">
            <ReportBar label="New leads" value={summary.leads.new} total={summary.leads.total} />
            <ReportBar
              label="Qualified"
              value={summary.leads.qualified}
              total={summary.leads.total}
            />
            <ReportBar
              label="Converted"
              value={summary.leads.converted}
              total={summary.leads.total}
            />
            <ReportBar
              label="Acquired"
              value={summary.deals.acquired}
              total={summary.deals.total}
            />
          </div>
        </div>

        <div className="content-section">
          <div className="section-heading">
            <div>
              <span className="section-kicker">Controls</span>
              <h2>Operational attention</h2>
            </div>
            <ShieldCheck size={20} />
          </div>
          <dl className="attention-list">
            <div>
              <dt>Unread alerts</dt>
              <dd>{summary.alerts.unread}</dd>
            </div>
            <div>
              <dt>Critical alerts</dt>
              <dd>{summary.alerts.critical}</dd>
            </div>
            <div>
              <dt>Blocked tasks</dt>
              <dd>{summary.tasks.blocked}</dd>
            </div>
            <div>
              <dt>Overdue tasks</dt>
              <dd>{summary.tasks.overdue}</dd>
            </div>
            <div>
              <dt>Open reviews</dt>
              <dd>{summary.reviews.open}</dd>
            </div>
            <div>
              <dt>Critical reviews</dt>
              <dd>{summary.reviews.critical}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="content-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">Controlled data delivery</span>
            <h2>CSV exports</h2>
          </div>
          <span className="count-label">Maximum 1,000 rows per file</span>
        </div>
        <div className="export-controls">
          <fieldset>
            <legend>State</legend>
            <div className="segmented-control">
              {(['ALL', 'LA', 'CA'] as const).map((state) => (
                <button
                  className={stateCode === state ? 'selected' : ''}
                  type="button"
                  key={state}
                  onClick={() => setStateCode(state)}
                >
                  {state === 'ALL' ? 'All' : state}
                </button>
              ))}
            </div>
          </fieldset>
          <label>
            <span>Minimum opportunity score</span>
            <input
              type="number"
              min="0"
              max="100"
              value={minScore}
              onChange={(event) => setMinScore(event.target.value)}
            />
          </label>
          {canExport ? (
            <div className="export-actions">
              <button
                className="quiet-button"
                type="button"
                disabled={pending !== null}
                onClick={() => void download('opportunities')}
              >
                <Download size={15} /> Opportunities
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={pending !== null}
                onClick={() => void download('deals')}
              >
                <Download size={15} /> Deals
              </button>
            </div>
          ) : (
            <p className="permission-note">Your role can view reports but cannot export data.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function ReportMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ReportBar({ label, value, total }: { label: string; value: number; total: number }) {
  const width = total === 0 ? 0 : Math.round((value / total) * 100);
  return (
    <div>
      <span>
        <strong>{label}</strong>
        <small>{value}</small>
      </span>
      <div
        className="report-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={value}
      >
        <i style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function percent(value: number | null): string {
  return value === null ? 'No data' : `${Math.round(value * 100)}%`;
}

function money(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function title(value: string): string {
  return value[0]!.toUpperCase() + value.slice(1);
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
