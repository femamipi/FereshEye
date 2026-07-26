import { describe, expect, it, vi } from 'vitest';
import {
  createDealSchema,
  createReviewCaseSchema,
  createWorkflowTaskSchema,
  decideReviewCaseSchema,
  PostgresWorkflowService,
  transitionDealSchema,
  updateLeadSchema,
  upsertAlertSubscriptionSchema,
} from './workflow-service.js';

describe('workflow service contracts', () => {
  it('requires dismissal reasons and optimistic versions', () => {
    expect(updateLeadSchema.safeParse({ status: 'dismissed', expectedVersion: 1 }).success).toBe(
      false,
    );
    expect(
      updateLeadSchema.safeParse({
        status: 'dismissed',
        dismissedReason: 'Not in buy box',
        expectedVersion: 1,
      }).success,
    ).toBe(true);
    expect(createDealSchema.safeParse({ expectedLeadVersion: 0 }).success).toBe(false);
  });

  it('requires secret references for external alert channels', () => {
    expect(upsertAlertSubscriptionSchema.safeParse({ channel: 'in_app' }).success).toBe(true);
    expect(upsertAlertSubscriptionSchema.safeParse({ channel: 'email' }).success).toBe(false);
    expect(
      upsertAlertSubscriptionSchema.safeParse({
        channel: 'email',
        destinationRef: 'secret://alerts/investor-email',
      }).success,
    ).toBe(true);
  });

  it('requires task parents and explicit review decisions', () => {
    expect(createWorkflowTaskSchema.safeParse({ title: 'Inspect roof' }).success).toBe(false);
    expect(
      createWorkflowTaskSchema.safeParse({
        title: 'Inspect roof',
        propertyId: '51000000-0000-4000-8000-000000000001',
      }).success,
    ).toBe(true);
    expect(
      createReviewCaseSchema.safeParse({
        propertyId: '51000000-0000-4000-8000-000000000001',
        reviewType: 'risk',
      }).success,
    ).toBe(true);
    expect(
      decideReviewCaseSchema.safeParse({ decision: 'approved', expectedVersion: 1 }).success,
    ).toBe(false);
  });

  it('maps invalid database deal transitions to a conflict', async () => {
    const client = {
      query: vi.fn().mockRejectedValue(new Error('invalid deal stage transition')),
    };
    const transactions = {
      read: vi.fn(),
      mutate: vi.fn(async (_audit, work) => work(client)),
    };
    const service = new PostgresWorkflowService(transactions as never);
    const input = transitionDealSchema.parse({
      expectedVersion: 1,
      stage: 'acquired',
      reason: 'invalid jump',
    });
    await expect(
      service.transitionDeal(
        'd0000000-0000-4000-8000-000000000001',
        input,
        '21000000-0000-4000-8000-000000000001',
        {
          tenantId: '20000000-0000-4000-8000-000000000001',
          userId: '21000000-0000-4000-8000-000000000001',
          actorType: 'user',
          action: 'deal.stage.update',
          resourceType: 'deal',
          outcome: 'succeeded',
        },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
