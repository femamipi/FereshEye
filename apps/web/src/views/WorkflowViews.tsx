import {
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  ExternalLink,
  Mail,
  PauseCircle,
  Play,
  Plus,
  Send,
  ShieldAlert,
  UserCheck,
  Webhook,
  X,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type {
  AlertSubscriptionResource,
  AlertResource,
  DealResource,
  InvestmentReviewCaseResource,
  LeadResource,
  WorkflowTaskResource,
} from '@eagleeye/shared';
import type { InvestorApi } from '../api.js';
import { EmptyState, ErrorState, InlineNotice, LoadingState } from '../components/States.js';
import { useApiResource } from '../use-api-resource.js';
import { label, Score, shortId, Status } from './DashboardView.js';

export function AlertsView({ api, canWrite = true }: { api: InvestorApi; canWrite?: boolean }) {
  const alerts = useApiResource((signal) => api.listAlerts(undefined, signal), [api]);
  const subscriptions = useApiResource((signal) => api.listAlertSubscriptions(signal), [api]);
  const [pending, setPending] = useState<string | null>(null);
  const [subscriptionPending, setSubscriptionPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const update = async (alert: AlertResource, status: 'read' | 'dismissed') => {
    setPending(alert.alertId);
    setNotice(null);
    try {
      await api.updateAlert(alert.alertId, { status, expectedVersion: alert.version });
      setNotice({
        kind: 'success',
        text: status === 'read' ? 'Alert marked read.' : 'Alert dismissed.',
      });
      alerts.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setPending(null);
    }
  };

  const toggleSubscription = async (subscription: AlertSubscriptionResource) => {
    setSubscriptionPending(subscription.alertSubscriptionId);
    setNotice(null);
    try {
      await api.upsertAlertSubscription({
        channel: subscription.channel,
        destinationRef: subscription.destinationRef,
        minimumSeverity: subscription.minimumSeverity,
        enabled: !subscription.enabled,
      });
      setNotice({
        kind: 'success',
        text: `${label(subscription.channel)} alerts ${subscription.enabled ? 'disabled' : 'enabled'}.`,
      });
      subscriptions.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setSubscriptionPending(null);
    }
  };

  const enableInApp = async () => {
    setSubscriptionPending('in_app');
    setNotice(null);
    try {
      await api.upsertAlertSubscription({
        channel: 'in_app',
        minimumSeverity: 'high',
        enabled: true,
      });
      setNotice({ kind: 'success', text: 'In-app alerts enabled.' });
      subscriptions.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setSubscriptionPending(null);
    }
  };

  if (alerts.loading && !alerts.data) return <LoadingState label="Loading opportunity alerts" />;
  if (alerts.error && !alerts.data)
    return <ErrorState message={alerts.error} retry={alerts.reload} />;

  return (
    <div className="view-stack">
      {notice && <InlineNotice kind={notice.kind}>{notice.text}</InlineNotice>}
      <section className="content-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">Notification policy</span>
            <h2>Delivery channels</h2>
          </div>
        </div>
        <div className="subscription-grid">
          {subscriptions.loading && <LoadingState label="Loading subscriptions" />}
          {subscriptions.data?.data.map((subscription) => (
            <div className="subscription-row" key={subscription.alertSubscriptionId}>
              {subscription.channel === 'email' ? (
                <Mail size={18} />
              ) : subscription.channel === 'webhook' ? (
                <Webhook size={18} />
              ) : (
                <Bell size={18} />
              )}
              <div>
                <strong>{label(subscription.channel)}</strong>
                <span>
                  {subscription.enabled
                    ? `${label(subscription.minimumSeverity)} and above`
                    : 'Disabled'}
                </span>
              </div>
              {canWrite && (
                <button
                  className="quiet-button compact"
                  type="button"
                  disabled={subscriptionPending === subscription.alertSubscriptionId}
                  onClick={() => void toggleSubscription(subscription)}
                >
                  {subscription.enabled ? 'Disable' : 'Enable'}
                </button>
              )}
            </div>
          ))}
          {canWrite && !subscriptions.loading && subscriptions.data?.data.length === 0 && (
            <button
              className="quiet-button"
              type="button"
              disabled={subscriptionPending === 'in_app'}
              onClick={() => void enableInApp()}
            >
              <Bell size={15} />
              Enable in-app alerts
            </button>
          )}
        </div>
      </section>

      <section className="content-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">Autonomous findings</span>
            <h2>Opportunity inbox</h2>
          </div>
          <span className="count-label">{alerts.data?.data.length ?? 0} alerts</span>
        </div>
        {alerts.data?.data.length === 0 ? (
          <EmptyState title="Inbox is clear" detail="New ranked opportunities will appear here." />
        ) : (
          <div className="data-table">
            <div className="table-row table-header alert-columns">
              <span>Opportunity</span>
              <span>Signal</span>
              <span>Score</span>
              <span>Status</span>
              <span>Actions</span>
            </div>
            {alerts.data?.data.map((alert) => (
              <div className="table-row alert-columns" key={alert.alertId}>
                <div className="cell-main">
                  <strong>{alert.title}</strong>
                  <span>
                    Property {shortId(alert.propertyId)} ·{' '}
                    {new Date(alert.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <span className={`severity severity-${alert.severity}`}>
                  {label(alert.severity)}
                </span>
                <Score value={alert.score} confidence={alert.confidenceScore} />
                <Status value={alert.status} />
                <div className="row-actions">
                  {canWrite && (
                    <>
                      {alert.status === 'unread' && (
                        <button
                          className="icon-button"
                          type="button"
                          disabled={pending === alert.alertId}
                          onClick={() => void update(alert, 'read')}
                          aria-label="Mark alert read"
                          title="Mark read"
                        >
                          <Check size={16} />
                        </button>
                      )}
                      {alert.status !== 'dismissed' && (
                        <button
                          className="icon-button"
                          type="button"
                          disabled={pending === alert.alertId}
                          onClick={() => void update(alert, 'dismissed')}
                          aria-label="Dismiss alert"
                          title="Dismiss"
                        >
                          <BellOff size={16} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function LeadsView({ api, canWrite = true }: { api: InvestorApi; canWrite?: boolean }) {
  const resource = useApiResource((signal) => api.listLeads(undefined, signal), [api]);
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const update = async (
    lead: LeadResource,
    status: 'qualified' | 'under_review' | 'dismissed',
    reason?: string,
  ) => {
    setPending(lead.leadId);
    setNotice(null);
    try {
      await api.updateLead(lead.leadId, {
        status,
        dismissedReason: status === 'dismissed' ? reason : undefined,
        expectedVersion: lead.version,
      });
      setNotice({ kind: 'success', text: `Lead moved to ${label(status)}.` });
      setEditing(null);
      resource.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setPending(null);
    }
  };

  const convert = async (lead: LeadResource, offer: number | null) => {
    setPending(lead.leadId);
    setNotice(null);
    try {
      await api.createDeal(lead.leadId, {
        expectedLeadVersion: lead.version,
        targetOfferPrice: offer,
      });
      setNotice({ kind: 'success', text: 'Lead converted to an underwriting deal.' });
      setEditing(null);
      resource.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setPending(null);
    }
  };

  if (resource.loading && !resource.data) return <LoadingState label="Loading lead queue" />;
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} retry={resource.reload} />;
  const leads = resource.data?.data ?? [];
  return (
    <div className="view-stack">
      {notice && <InlineNotice kind={notice.kind}>{notice.text}</InlineNotice>}
      <WorkflowHeader
        kicker="Acquisition triage"
        title="Lead queue"
        count={`${leads.length} leads`}
      />
      {leads.length === 0 ? (
        <EmptyState
          title="No leads are waiting"
          detail="Qualified autonomous alerts become leads here."
        />
      ) : (
        <div className="data-table">
          <div className="table-row table-header lead-columns">
            <span>Property</span>
            <span>Priority</span>
            <span>Score</span>
            <span>Status</span>
            <span>Action</span>
          </div>
          {leads.map((lead) => (
            <div className="table-group" key={lead.leadId}>
              <div className="table-row lead-columns">
                <div className="cell-main">
                  <strong>Property {shortId(lead.propertyId)}</strong>
                  <span>{lead.sourceReason ?? 'Autonomous opportunity'}</span>
                </div>
                <span className={`severity severity-${lead.priority ?? 'medium'}`}>
                  {label(lead.priority ?? 'medium')}
                </span>
                <Score value={lead.currentScore} confidence={lead.confidenceScore} />
                <Status value={lead.status} />
                <div className="row-actions">
                  {canWrite && !['converted', 'dismissed'].includes(lead.status) && (
                    <button
                      className="quiet-button compact"
                      type="button"
                      onClick={() => setEditing(editing === lead.leadId ? null : lead.leadId)}
                    >
                      Review <ExternalLink size={14} />
                    </button>
                  )}
                </div>
              </div>
              {editing === lead.leadId && (
                <LeadActionPanel
                  lead={lead}
                  pending={pending === lead.leadId}
                  update={update}
                  convert={convert}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LeadActionPanel({
  lead,
  pending,
  update,
  convert,
}: {
  lead: LeadResource;
  pending: boolean;
  update(
    lead: LeadResource,
    status: 'qualified' | 'under_review' | 'dismissed',
    reason?: string,
  ): Promise<void>;
  convert(lead: LeadResource, offer: number | null): Promise<void>;
}) {
  const [dismissReason, setDismissReason] = useState('');
  const [offer, setOffer] = useState('');
  return (
    <div className="action-panel">
      <div>
        <strong>Triage decision</strong>
        <span>Version {lead.version} will be checked before committing.</span>
      </div>
      <div className="action-fields">
        <button
          className="quiet-button"
          type="button"
          disabled={pending}
          onClick={() => void update(lead, 'qualified')}
        >
          <UserCheck size={15} /> Qualify
        </button>
        <button
          className="quiet-button"
          type="button"
          disabled={pending}
          onClick={() => void update(lead, 'under_review')}
        >
          <ShieldAlert size={15} /> Review
        </button>
        <label>
          <span>Target offer</span>
          <input
            type="number"
            min="0"
            value={offer}
            onChange={(event) => setOffer(event.target.value)}
            placeholder="Optional"
          />
        </label>
        <button
          className="primary-button"
          type="button"
          disabled={pending}
          onClick={() => void convert(lead, offer ? Number(offer) : null)}
        >
          <CircleDollarSign size={15} /> Create deal
        </button>
      </div>
      <div className="dismiss-row">
        <label>
          <span>Dismissal reason</span>
          <input
            value={dismissReason}
            onChange={(event) => setDismissReason(event.target.value)}
            placeholder="Required to dismiss"
          />
        </label>
        <button
          className="danger-button"
          type="button"
          disabled={pending || !dismissReason.trim()}
          onClick={() => void update(lead, 'dismissed', dismissReason.trim())}
        >
          <X size={15} /> Dismiss
        </button>
      </div>
    </div>
  );
}

export function DealsView({ api, canWrite = true }: { api: InvestorApi; canWrite?: boolean }) {
  const resource = useApiResource((signal) => api.listDeals(undefined, signal), [api]);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const transition = async (deal: DealResource, stage: DealResource['stage']) => {
    setPending(deal.dealId);
    setNotice(null);
    try {
      await api.transitionDeal(deal.dealId, {
        expectedVersion: deal.version,
        stage,
        reason: `Investor workspace transition from ${label(deal.stage)} to ${label(stage)}`,
      });
      setNotice({ kind: 'success', text: `Deal moved to ${label(stage)}.` });
      resource.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setPending(null);
    }
  };
  if (resource.loading && !resource.data) return <LoadingState label="Loading deal pipeline" />;
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} retry={resource.reload} />;
  const deals = resource.data?.data ?? [];
  const stages: DealResource['stage'][] = [
    'underwriting',
    'due_diligence',
    'offer_preparation',
    'offer_submitted',
    'under_contract',
    'closing',
    'acquired',
    'lost',
    'withdrawn',
  ];
  return (
    <div className="view-stack">
      {notice && <InlineNotice kind={notice.kind}>{notice.text}</InlineNotice>}
      <WorkflowHeader
        kicker="Acquisition execution"
        title="Deal pipeline"
        count={`${deals.length} deals`}
      />
      <div className="deal-board">
        {stages.map((stage) => (
          <section className="deal-column" key={stage}>
            <div className="deal-column-heading">
              <strong>{label(stage)}</strong>
              <span>{deals.filter((deal) => deal.stage === stage).length}</span>
            </div>
            {deals
              .filter((deal) => deal.stage === stage)
              .map((deal) => (
                <article className="deal-card" key={deal.dealId}>
                  <span className="section-kicker">Property {shortId(deal.propertyId)}</span>
                  <strong>{money(deal.targetOfferPrice)}</strong>
                  <span>Target offer</span>
                  <div className="deal-meta">
                    <Clock3 size={14} />
                    Updated {new Date(deal.updatedAt).toLocaleDateString()}
                  </div>
                  {canWrite && nextStage(deal.stage) && (
                    <button
                      className="quiet-button"
                      type="button"
                      disabled={pending === deal.dealId}
                      onClick={() => void transition(deal, nextStage(deal.stage)!)}
                    >
                      Advance to {label(nextStage(deal.stage)!)} <Send size={14} />
                    </button>
                  )}
                  {canWrite && canWithdraw(deal.stage) && (
                    <button
                      className="quiet-button"
                      type="button"
                      disabled={pending === deal.dealId}
                      onClick={() => void transition(deal, 'withdrawn')}
                    >
                      <PauseCircle size={14} /> Withdraw
                    </button>
                  )}
                  {canWrite && canLose(deal.stage) && (
                    <button
                      className="danger-button"
                      type="button"
                      disabled={pending === deal.dealId}
                      onClick={() => void transition(deal, 'lost')}
                    >
                      <X size={14} /> Mark lost
                    </button>
                  )}
                </article>
              ))}
            {deals.every((deal) => deal.stage !== stage) && (
              <p className="column-empty">No deals</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

export function TasksView({ api, canWrite = true }: { api: InvestorApi; canWrite?: boolean }) {
  const resource = useApiResource((signal) => api.listTasks(undefined, signal), [api]);
  const [showCreate, setShowCreate] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const updateStatus = async (
    task: WorkflowTaskResource,
    status: WorkflowTaskResource['status'],
  ) => {
    setPending(task.taskId);
    setNotice(null);
    try {
      await api.updateTask(task.taskId, { status, expectedVersion: task.version });
      setNotice({ kind: 'success', text: `Task moved to ${label(status)}.` });
      resource.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setPending(null);
    }
  };

  if (resource.loading && !resource.data) return <LoadingState label="Loading workflow tasks" />;
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} retry={resource.reload} />;
  const tasks = resource.data?.data ?? [];
  return (
    <div className="view-stack">
      {notice && <InlineNotice kind={notice.kind}>{notice.text}</InlineNotice>}
      <WorkflowHeader
        kicker="Execution queue"
        title="Workflow tasks"
        count={`${tasks.length} tasks`}
        action={
          canWrite ? (
            <button
              className="primary-button"
              type="button"
              onClick={() => setShowCreate(!showCreate)}
            >
              <Plus size={15} />
              New task
            </button>
          ) : undefined
        }
      />
      {showCreate && (
        <CreateTaskForm
          api={api}
          close={() => setShowCreate(false)}
          completed={() => {
            setShowCreate(false);
            resource.reload();
            setNotice({ kind: 'success', text: 'Task created.' });
          }}
        />
      )}
      {tasks.length === 0 ? (
        <EmptyState
          title="No tasks are open"
          detail="Create a property or deal task to coordinate diligence."
        />
      ) : (
        <div className="data-table">
          <div className="table-row table-header task-columns">
            <span>Task</span>
            <span>Priority</span>
            <span>Due</span>
            <span>Status</span>
            <span>Action</span>
          </div>
          {tasks.map((task) => (
            <div className="table-row task-columns" key={task.taskId}>
              <div className="cell-main">
                <strong>{task.title}</strong>
                <span>
                  {task.dealId
                    ? `Deal ${shortId(task.dealId)}`
                    : `Property ${shortId(task.propertyId!)}`}
                </span>
              </div>
              <span className={`severity severity-${task.priority ?? 'medium'}`}>
                {label(task.priority ?? 'medium')}
              </span>
              <span>{task.dueAt ? new Date(task.dueAt).toLocaleDateString() : 'No due date'}</span>
              <Status value={task.status} />
              <div className="row-actions">
                {canWrite && task.status === 'open' && (
                  <button
                    className="icon-button"
                    type="button"
                    disabled={pending === task.taskId}
                    onClick={() => void updateStatus(task, 'in_progress')}
                    aria-label={`Start ${task.title}`}
                    title="Start"
                  >
                    <Play size={17} />
                  </button>
                )}
                {canWrite && task.status === 'blocked' && (
                  <button
                    className="icon-button"
                    type="button"
                    disabled={pending === task.taskId}
                    onClick={() => void updateStatus(task, 'in_progress')}
                    aria-label={`Resume ${task.title}`}
                    title="Resume"
                  >
                    <Play size={17} />
                  </button>
                )}
                {canWrite && ['open', 'in_progress'].includes(task.status) && (
                  <button
                    className="icon-button"
                    type="button"
                    disabled={pending === task.taskId}
                    onClick={() => void updateStatus(task, 'blocked')}
                    aria-label={`Block ${task.title}`}
                    title="Block"
                  >
                    <PauseCircle size={17} />
                  </button>
                )}
                {canWrite && !['completed', 'cancelled'].includes(task.status) && (
                  <button
                    className="icon-button"
                    type="button"
                    disabled={pending === task.taskId}
                    onClick={() => void updateStatus(task, 'completed')}
                    aria-label={`Complete ${task.title}`}
                    title="Complete"
                  >
                    <CheckCircle2 size={17} />
                  </button>
                )}
                {canWrite && !['completed', 'cancelled'].includes(task.status) && (
                  <button
                    className="icon-button"
                    type="button"
                    disabled={pending === task.taskId}
                    onClick={() => void updateStatus(task, 'cancelled')}
                    aria-label={`Cancel ${task.title}`}
                    title="Cancel"
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CreateTaskForm({
  api,
  close,
  completed,
}: {
  api: InvestorApi;
  close(): void;
  completed(): void;
}) {
  const [propertyId, setPropertyId] = useState('');
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await api.createTask({ propertyId: propertyId.trim(), title: title.trim(), priority });
      completed();
    } catch (caught) {
      setError(message(caught));
    }
  };
  return (
    <form className="inline-form" onSubmit={(event) => void submit(event)}>
      <label>
        <span>Property ID</span>
        <input
          required
          value={propertyId}
          onChange={(event) => setPropertyId(event.target.value)}
        />
      </label>
      <label>
        <span>Task title</span>
        <input
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        <span>Priority</span>
        <select
          value={priority}
          onChange={(event) => setPriority(event.target.value as typeof priority)}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>
      </label>
      <div className="form-actions">
        <button className="quiet-button" type="button" onClick={close}>
          Cancel
        </button>
        <button className="primary-button" type="submit">
          <Plus size={15} />
          Create
        </button>
      </div>
      {error && <InlineNotice kind="error">{error}</InlineNotice>}
    </form>
  );
}

export function ReviewsView({ api, canReview = true }: { api: InvestorApi; canReview?: boolean }) {
  const resource = useApiResource((signal) => api.listReviews(undefined, signal), [api]);
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const decide = async (
    review: InvestmentReviewCaseResource,
    decision: 'approved' | 'rejected' | 'inspection_required',
    notes: string,
  ) => {
    setPending(true);
    try {
      await api.decideReview(review.reviewCaseId, {
        decision,
        notes,
        expectedVersion: review.version,
      });
      setNotice({ kind: 'success', text: `Review marked ${label(decision)}.` });
      setSelected(null);
      resource.reload();
    } catch (caught) {
      setNotice({ kind: 'error', text: message(caught) });
    } finally {
      setPending(false);
    }
  };

  if (resource.loading && !resource.data)
    return <LoadingState label="Loading human review queue" />;
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} retry={resource.reload} />;
  const reviews = resource.data?.data ?? [];
  return (
    <div className="view-stack">
      {notice && <InlineNotice kind={notice.kind}>{notice.text}</InlineNotice>}
      <WorkflowHeader
        kicker="Human control plane"
        title="Investment reviews"
        count={`${reviews.length} cases`}
      />
      {reviews.length === 0 ? (
        <EmptyState
          title="No reviews are waiting"
          detail="Escalated score, risk, renovation, identity, and offer cases appear here."
        />
      ) : (
        <div className="review-layout">
          <div className="data-table">
            {reviews.map((review) => (
              <button
                className={`review-row ${selected === review.reviewCaseId ? 'selected' : ''}`}
                type="button"
                key={review.reviewCaseId}
                onClick={() => setSelected(review.reviewCaseId)}
              >
                <span className={`priority-marker ${review.priority}`} />
                <span className="cell-main">
                  <strong>{label(review.reviewType)}</strong>
                  <span>Property {shortId(review.propertyId)}</span>
                </span>
                <Status value={review.status} />
              </button>
            ))}
          </div>
          <div className="review-panel">
            {selected ? (
              <ReviewDecision
                review={reviews.find((review) => review.reviewCaseId === selected)!}
                pending={pending}
                decide={decide}
                canReview={canReview}
              />
            ) : (
              <EmptyState
                title="Select a review"
                detail="Inspect the evidence before recording a decision."
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ReviewDecision({
  review,
  pending,
  decide,
  canReview,
}: {
  review: InvestmentReviewCaseResource;
  pending: boolean;
  decide(
    review: InvestmentReviewCaseResource,
    decision: 'approved' | 'rejected' | 'inspection_required',
    notes: string,
  ): Promise<void>;
  canReview: boolean;
}) {
  const [notes, setNotes] = useState('');
  const canDecide = canReview && (review.status === 'open' || review.status === 'in_review');
  return (
    <div className="decision-content">
      <div>
        <span className="section-kicker">{label(review.reviewType)}</span>
        <h2>Review evidence</h2>
      </div>
      <dl className="evidence-list">
        {Object.entries(review.evidence)
          .slice(0, 20)
          .map(([key, value]) => (
            <div key={key}>
              <dt>{label(key)}</dt>
              <dd>{renderEvidence(value)}</dd>
            </div>
          ))}
      </dl>
      {canDecide ? (
        <>
          <label className="notes-field">
            <span>Decision notes</span>
            <textarea
              required
              maxLength={4000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Record the evidence considered and rationale"
            />
          </label>
          <div className="decision-actions">
            <button
              className="quiet-button"
              type="button"
              disabled={pending || !notes.trim()}
              onClick={() => void decide(review, 'inspection_required', notes.trim())}
            >
              <ShieldAlert size={15} />
              Inspect
            </button>
            <button
              className="danger-button"
              type="button"
              disabled={pending || !notes.trim()}
              onClick={() => void decide(review, 'rejected', notes.trim())}
            >
              <X size={15} />
              Reject
            </button>
            <button
              className="primary-button"
              type="button"
              disabled={pending || !notes.trim()}
              onClick={() => void decide(review, 'approved', notes.trim())}
            >
              <Check size={15} />
              Approve
            </button>
          </div>
        </>
      ) : (
        <dl className="evidence-list">
          <div>
            <dt>Decision</dt>
            <dd>{label(review.status)}</dd>
          </div>
          <div>
            <dt>Decision notes</dt>
            <dd>{review.decisionNotes ?? 'No decision notes recorded'}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

function WorkflowHeader({
  kicker,
  title,
  count,
  action,
}: {
  kicker: string;
  title: string;
  count: string;
  action?: ReactNode;
}) {
  return (
    <section className="workflow-heading">
      <div>
        <span className="section-kicker">{kicker}</span>
        <h2>{title}</h2>
      </div>
      <div className="workflow-heading-actions">
        <span className="count-label">{count}</span>
        {action}
      </div>
    </section>
  );
}

function nextStage(stage: DealResource['stage']): DealResource['stage'] | null {
  const transitions: Partial<Record<DealResource['stage'], DealResource['stage']>> = {
    underwriting: 'due_diligence',
    due_diligence: 'offer_preparation',
    offer_preparation: 'offer_submitted',
    offer_submitted: 'under_contract',
    under_contract: 'closing',
    closing: 'acquired',
  };
  return transitions[stage] ?? null;
}

function canWithdraw(stage: DealResource['stage']): boolean {
  return ['underwriting', 'due_diligence', 'offer_preparation', 'offer_submitted'].includes(stage);
}

function canLose(stage: DealResource['stage']): boolean {
  return ['offer_submitted', 'under_contract', 'closing'].includes(stage);
}

function money(value: number | null): string {
  if (value === null) return 'Not set';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Number(value));
}

function renderEvidence(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function message(caught: unknown): string {
  return caught instanceof Error ? caught.message : 'The workflow action failed';
}
