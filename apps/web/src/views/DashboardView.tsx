import {
  ArrowRight,
  BellRing,
  BriefcaseBusiness,
  CheckCircle2,
  ClipboardCheck,
  Gauge,
  Users,
} from 'lucide-react';
import type {
  AlertResource,
  DealResource,
  InvestmentReviewCaseResource,
  LeadResource,
  WorkflowTaskResource,
} from '@eagleeye/shared';
import type { InvestorApi } from '../api.js';
import type { AppView } from '../components/AppShell.js';
import { ErrorState, LoadingState } from '../components/States.js';
import { useApiResource } from '../use-api-resource.js';

interface DashboardData {
  alerts: AlertResource[];
  leads: LeadResource[];
  deals: DealResource[];
  tasks: WorkflowTaskResource[];
  reviews: InvestmentReviewCaseResource[];
}

export function DashboardView({
  api,
  onNavigate,
}: {
  api: InvestorApi;
  onNavigate(view: AppView): void;
}) {
  const resource = useApiResource<DashboardData>(
    async (signal) => {
      const [alerts, leads, deals, tasks, reviews] = await Promise.all([
        api.listAlerts('unread', signal),
        api.listLeads(undefined, signal),
        api.listDeals(undefined, signal),
        api.listTasks(undefined, signal),
        api.listReviews('open', signal),
      ]);
      return {
        alerts: alerts.data,
        leads: leads.data,
        deals: deals.data,
        tasks: tasks.data,
        reviews: reviews.data,
      };
    },
    [api],
  );

  if (resource.loading && !resource.data) return <LoadingState label="Loading acquisition desk" />;
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} retry={resource.reload} />;

  const data = resource.data!;
  const activeDeals = data.deals.filter(
    (deal) => !['acquired', 'lost', 'withdrawn'].includes(deal.stage),
  );
  const openTasks = data.tasks.filter((task) => !['completed', 'cancelled'].includes(task.status));
  const highPriorityLeads = data.leads.filter((lead) =>
    ['high', 'critical'].includes(lead.priority ?? ''),
  );
  const averageScore =
    highPriorityLeads.length === 0
      ? null
      : highPriorityLeads.reduce((sum, lead) => sum + (lead.currentScore ?? 0), 0) /
        highPriorityLeads.length;

  return (
    <div className="view-stack">
      <section className="metric-grid" aria-label="Portfolio overview">
        <Metric
          label="Unread alerts"
          value={data.alerts.length}
          detail="Requires triage"
          icon={BellRing}
          tone="signal"
          onClick={() => onNavigate('alerts')}
        />
        <Metric
          label="High-priority leads"
          value={highPriorityLeads.length}
          detail={
            averageScore === null ? 'No scored leads' : `${averageScore.toFixed(1)} avg score`
          }
          icon={Users}
          tone="positive"
          onClick={() => onNavigate('leads')}
        />
        <Metric
          label="Active deals"
          value={activeDeals.length}
          detail="Across acquisition stages"
          icon={BriefcaseBusiness}
          tone="neutral"
          onClick={() => onNavigate('deals')}
        />
        <Metric
          label="Open tasks"
          value={openTasks.length}
          detail={`${data.reviews.length} reviews waiting`}
          icon={CheckCircle2}
          tone="warning"
          onClick={() => onNavigate('tasks')}
        />
      </section>

      <section className="dashboard-grid">
        <div className="content-section">
          <div className="section-heading">
            <div>
              <span className="section-kicker">Opportunity queue</span>
              <h2>Highest-scoring leads</h2>
            </div>
            <button className="quiet-button" type="button" onClick={() => onNavigate('leads')}>
              View all <ArrowRight size={15} />
            </button>
          </div>
          <div className="compact-list">
            {data.leads.slice(0, 5).map((lead) => (
              <div className="compact-row" key={lead.leadId}>
                <span className={`priority-marker ${lead.priority ?? 'medium'}`} />
                <div className="compact-main">
                  <strong>Property {shortId(lead.propertyId)}</strong>
                  <span>
                    {label(lead.status)} · {label(lead.priority ?? 'medium')}
                  </span>
                </div>
                <Score value={lead.currentScore} confidence={lead.confidenceScore} />
              </div>
            ))}
            {data.leads.length === 0 && <p className="table-empty">No leads are waiting.</p>}
          </div>
        </div>

        <div className="content-section">
          <div className="section-heading">
            <div>
              <span className="section-kicker">Human controls</span>
              <h2>Review workload</h2>
            </div>
            <button className="quiet-button" type="button" onClick={() => onNavigate('reviews')}>
              Review queue <ArrowRight size={15} />
            </button>
          </div>
          <div className="review-summary">
            <Gauge size={32} aria-hidden="true" />
            <div>
              <strong>{data.reviews.length}</strong>
              <span>open investment decisions</span>
            </div>
          </div>
          <div className="compact-list">
            {data.reviews.slice(0, 4).map((review) => (
              <div className="compact-row" key={review.reviewCaseId}>
                <ClipboardCheck size={17} />
                <div className="compact-main">
                  <strong>{label(review.reviewType)}</strong>
                  <span>
                    {label(review.priority)} priority · Property {shortId(review.propertyId)}
                  </span>
                </div>
                <Status value={review.status} />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="content-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">Deal velocity</span>
            <h2>Active acquisition stages</h2>
          </div>
          <button className="quiet-button" type="button" onClick={() => onNavigate('deals')}>
            Open pipeline <ArrowRight size={15} />
          </button>
        </div>
        <div className="stage-strip">
          {[
            'underwriting',
            'due_diligence',
            'offer_preparation',
            'offer_submitted',
            'under_contract',
            'closing',
          ].map((stage) => (
            <div key={stage}>
              <strong>{activeDeals.filter((deal) => deal.stage === stage).length}</strong>
              <span>{label(stage)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Metric({
  label: metricLabel,
  value,
  detail,
  icon: Icon,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  detail: string;
  icon: typeof BellRing;
  tone: string;
  onClick(): void;
}) {
  return (
    <button className={`metric ${tone}`} type="button" onClick={onClick}>
      <span className="metric-icon">
        <Icon size={19} />
      </span>
      <span className="metric-copy">
        <span>{metricLabel}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </span>
      <ArrowRight size={16} className="metric-arrow" />
    </button>
  );
}

export function Score({ value, confidence }: { value: number | null; confidence: number | null }) {
  return (
    <div className="score-cell">
      <strong>{value === null ? '—' : Number(value).toFixed(1)}</strong>
      <span>
        {confidence === null ? 'No confidence' : `${Math.round(Number(confidence) * 100)}% conf.`}
      </span>
    </div>
  );
}

export function Status({ value }: { value: string }) {
  return <span className={`status-pill status-${value}`}>{label(value)}</span>;
}

export function label(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (match) => match.toUpperCase());
}

export function shortId(value: string): string {
  return value.slice(0, 8);
}
