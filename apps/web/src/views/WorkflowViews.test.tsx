import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AlertSubscriptionResource,
  DealResource,
  InvestmentReviewCaseResource,
  LeadResource,
  WorkflowTaskResource,
} from '@eagleeye/shared';
import { fakeApi } from '../test/fakes.js';
import { AlertsView, DealsView, LeadsView, ReviewsView, TasksView } from './WorkflowViews.js';

describe('investor workflow views', () => {
  it('submits the current lead version during qualification', async () => {
    const lead: LeadResource = {
      leadId: 'a1000000-0000-4000-8000-000000000001',
      propertyId: '51000000-0000-4000-8000-000000000001',
      assignedToUserId: null,
      status: 'new',
      priority: 'high',
      currentScore: 86,
      confidenceScore: 0.82,
      sourceReason: 'Ranked opportunity',
      discoveredAt: '2026-07-25T12:00:00.000Z',
      updatedAt: '2026-07-25T12:00:00.000Z',
      version: 4,
    };
    const updateLead = vi.fn(async () => ({ data: { ...lead, status: 'qualified' as const } }));
    const api = fakeApi({
      listLeads: vi.fn(async () => ({ data: [lead], meta: { limit: 50 } })),
      updateLead,
    });
    render(<LeadsView api={api} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Qualify' }));

    await waitFor(() =>
      expect(updateLead).toHaveBeenCalledWith(lead.leadId, {
        status: 'qualified',
        dismissedReason: undefined,
        expectedVersion: 4,
      }),
    );
    expect(await screen.findByText('Lead moved to Qualified.')).toBeTruthy();
  });

  it('keeps acquisition mutation controls hidden for read-only actors', async () => {
    const lead: LeadResource = {
      leadId: 'a1000000-0000-4000-8000-000000000009',
      propertyId: '51000000-0000-4000-8000-000000000001',
      assignedToUserId: null,
      status: 'new',
      priority: 'medium',
      currentScore: 74,
      confidenceScore: 0.7,
      sourceReason: 'Ranked opportunity',
      discoveredAt: '2026-07-25T12:00:00.000Z',
      updatedAt: '2026-07-25T12:00:00.000Z',
      version: 1,
    };
    const api = fakeApi({
      listLeads: vi.fn(async () => ({ data: [lead], meta: { limit: 50 } })),
    });
    render(<LeadsView api={api} canWrite={false} />);

    expect(await screen.findByText('Property 51000000')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Review' })).toBeNull();
  });

  it('requires review notes and submits the current review version', async () => {
    const review: InvestmentReviewCaseResource = {
      reviewCaseId: 'b1000000-0000-4000-8000-000000000001',
      propertyId: '51000000-0000-4000-8000-000000000001',
      leadId: null,
      reviewType: 'risk',
      status: 'open',
      priority: 'critical',
      assignedToUserId: null,
      evidence: { floodRisk: 'high' },
      decisionNotes: null,
      decidedByUserId: null,
      decidedAt: null,
      dueAt: null,
      version: 3,
    };
    const decideReview = vi.fn(async () => ({
      data: { ...review, status: 'inspection_required' as const },
    }));
    const api = fakeApi({
      listReviews: vi.fn(async () => ({ data: [review], meta: { limit: 50 } })),
      decideReview,
    });
    render(<ReviewsView api={api} />);

    fireEvent.click(await screen.findByRole('button', { name: /Risk/ }));
    const inspect = screen.getByRole('button', { name: 'Inspect' });
    expect(inspect).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Decision notes'), {
      target: { value: 'Order flood elevation inspection.' },
    });
    fireEvent.click(inspect);

    await waitFor(() =>
      expect(decideReview).toHaveBeenCalledWith(review.reviewCaseId, {
        decision: 'inspection_required',
        notes: 'Order flood elevation inspection.',
        expectedVersion: 3,
      }),
    );
  });

  it('preserves subscription policy while disabling its delivery channel', async () => {
    const subscription: AlertSubscriptionResource = {
      alertSubscriptionId: 'c1000000-0000-4000-8000-000000000001',
      channel: 'email',
      destinationRef: 'primary',
      minimumSeverity: 'high',
      enabled: true,
      updatedAt: '2026-07-25T12:00:00.000Z',
    };
    const upsertAlertSubscription = vi.fn();
    const api = fakeApi({
      listAlertSubscriptions: vi.fn(async () => ({
        data: [subscription],
        meta: { limit: 50 },
      })),
      upsertAlertSubscription,
    });
    render(<AlertsView api={api} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Disable' }));

    await waitFor(() =>
      expect(upsertAlertSubscription).toHaveBeenCalledWith({
        channel: 'email',
        destinationRef: 'primary',
        minimumSeverity: 'high',
        enabled: false,
      }),
    );
  });

  it('exposes valid terminal deal transitions with optimistic concurrency', async () => {
    const deal: DealResource = {
      dealId: 'd1000000-0000-4000-8000-000000000001',
      leadId: 'a1000000-0000-4000-8000-000000000001',
      propertyId: '51000000-0000-4000-8000-000000000001',
      stage: 'offer_submitted',
      targetOfferPrice: 180000,
      approvedOfferPrice: null,
      submittedOfferPrice: 180000,
      acceptedPrice: null,
      acquisitionStatus: 'active',
      ownerUserId: null,
      updatedAt: '2026-07-25T12:00:00.000Z',
      version: 6,
    };
    const transitionDeal = vi.fn();
    const api = fakeApi({
      listDeals: vi.fn(async () => ({ data: [deal], meta: { limit: 50 } })),
      transitionDeal,
    });
    render(<DealsView api={api} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Mark lost' }));

    await waitFor(() =>
      expect(transitionDeal).toHaveBeenCalledWith(deal.dealId, {
        expectedVersion: 6,
        stage: 'lost',
        reason: 'Investor workspace transition from Offer Submitted to Lost',
      }),
    );
  });

  it('supports blocked task state and preserves the current task version', async () => {
    const task: WorkflowTaskResource = {
      taskId: 'e1000000-0000-4000-8000-000000000001',
      dealId: null,
      propertyId: '51000000-0000-4000-8000-000000000001',
      assignedToUserId: null,
      taskType: 'inspection',
      title: 'Confirm roof condition',
      description: null,
      status: 'in_progress',
      priority: 'high',
      dueAt: null,
      completedAt: null,
      version: 8,
    };
    const updateTask = vi.fn();
    const api = fakeApi({
      listTasks: vi.fn(async () => ({ data: [task], meta: { limit: 50 } })),
      updateTask,
    });
    render(<TasksView api={api} />);

    fireEvent.click(await screen.findByRole('button', { name: `Block ${task.title}` }));

    await waitFor(() =>
      expect(updateTask).toHaveBeenCalledWith(task.taskId, {
        status: 'blocked',
        expectedVersion: 8,
      }),
    );
  });

  it('renders completed review decisions as read-only evidence', async () => {
    const review: InvestmentReviewCaseResource = {
      reviewCaseId: 'b1000000-0000-4000-8000-000000000002',
      propertyId: '51000000-0000-4000-8000-000000000001',
      leadId: null,
      reviewType: 'offer',
      status: 'approved',
      priority: 'medium',
      assignedToUserId: null,
      evidence: { recommendedOffer: 180000 },
      decisionNotes: 'Comparable evidence is sufficient.',
      decidedByUserId: '21000000-0000-4000-8000-000000000001',
      decidedAt: '2026-07-25T12:00:00.000Z',
      dueAt: null,
      version: 2,
    };
    const api = fakeApi({
      listReviews: vi.fn(async () => ({ data: [review], meta: { limit: 50 } })),
    });
    render(<ReviewsView api={api} />);

    fireEvent.click(await screen.findByRole('button', { name: /Offer/ }));

    expect(screen.getByText('Comparable evidence is sufficient.')).toBeTruthy();
    expect(screen.queryByLabelText('Decision notes')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});
