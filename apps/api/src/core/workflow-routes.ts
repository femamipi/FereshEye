import type { Request, Response, Router } from 'express';
import type {
  AlertResource,
  AlertSubscriptionResource,
  DealResource,
  InvestmentReviewCaseResource,
  LeadResource,
  WorkflowCollectionResponse,
  WorkflowItemResponse,
  WorkflowTaskResource,
} from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import { asyncHandler, mutationAudit, parseRequest, requireUserId } from './http.js';
import {
  createDealSchema,
  createReviewCaseSchema,
  createWorkflowTaskSchema,
  decideReviewCaseSchema,
  transitionDealSchema,
  updateAlertSchema,
  updateLeadSchema,
  updateWorkflowTaskSchema,
  upsertAlertSubscriptionSchema,
  workflowIdParamsSchema,
  workflowListQuerySchema,
  type WorkflowService,
} from './workflow-service.js';

type Collection<T> = WorkflowCollectionResponse<T>;
type Item<T> = WorkflowItemResponse<T>;

export function registerWorkflowRoutes(
  router: Router,
  security: SecurityDependencies,
  service: WorkflowService,
): void {
  router.get(
    '/alert-subscriptions',
    requirePermission('deals:read'),
    audited(security, 'alert_subscription.read', 'alert_subscription'),
    asyncHandler(
      async (request: Request, response: Response<Collection<AlertSubscriptionResource>>) => {
        const context = getSecurityContext(request)!;
        response.status(200).json({
          data: await service.listAlertSubscriptions(context.tenantId, requireUserId(request)),
          meta: { limit: 3 },
        });
      },
    ),
  );
  router.put(
    '/alert-subscriptions',
    requirePermission('deals:write'),
    audited(security, 'alert_subscription.update', 'alert_subscription', true),
    asyncHandler(async (request: Request, response: Response<Item<AlertSubscriptionResource>>) => {
      const input = parseRequest(upsertAlertSubscriptionSchema, request.body);
      response.status(200).json({
        data: await service.upsertAlertSubscription(
          input,
          requireUserId(request),
          mutationAudit(request, 'alert_subscription.update', 'alert_subscription'),
        ),
      });
    }),
  );

  registerList<AlertResource>(router, security, '/alerts', 'alert.read', (tenant, status, limit) =>
    service.listAlerts(tenant, status, limit),
  );
  router.patch(
    '/alerts/:workflowId',
    requirePermission('deals:write'),
    audited(security, 'alert.update', 'alert', true),
    asyncHandler(async (request: Request, response: Response<Item<AlertResource>>) => {
      const { workflowId } = parseRequest(workflowIdParamsSchema, request.params);
      const input = parseRequest(updateAlertSchema, request.body);
      response.status(200).json({
        data: await service.updateAlert(
          workflowId,
          input,
          mutationAudit(request, 'alert.update', 'alert', workflowId),
        ),
      });
    }),
  );

  registerList<LeadResource>(router, security, '/leads', 'lead.read', (tenant, status, limit) =>
    service.listLeads(tenant, status, limit),
  );
  router.patch(
    '/leads/:workflowId',
    requirePermission('deals:write'),
    audited(security, 'lead.update', 'lead', true),
    asyncHandler(async (request: Request, response: Response<Item<LeadResource>>) => {
      const { workflowId } = parseRequest(workflowIdParamsSchema, request.params);
      const input = parseRequest(updateLeadSchema, request.body);
      response.status(200).json({
        data: await service.updateLead(
          workflowId,
          input,
          requireUserId(request),
          mutationAudit(request, 'lead.update', 'lead', workflowId),
        ),
      });
    }),
  );
  router.post(
    '/leads/:workflowId/deals',
    requirePermission('deals:write'),
    audited(security, 'deal.create', 'deal', true),
    asyncHandler(async (request: Request, response: Response<Item<DealResource>>) => {
      const { workflowId } = parseRequest(workflowIdParamsSchema, request.params);
      const input = parseRequest(createDealSchema, request.body);
      const item = await service.createDeal(
        workflowId,
        input,
        requireUserId(request),
        mutationAudit(request, 'deal.create', 'deal'),
      );
      response.status(201).location(`/v1/deals/${item.dealId}`).json({ data: item });
    }),
  );

  registerList<DealResource>(router, security, '/deals', 'deal.read', (tenant, status, limit) =>
    service.listDeals(tenant, status, limit),
  );
  router.patch(
    '/deals/:workflowId/stage',
    requirePermission('deals:write'),
    audited(security, 'deal.stage.update', 'deal', true),
    asyncHandler(async (request: Request, response: Response<Item<DealResource>>) => {
      const { workflowId } = parseRequest(workflowIdParamsSchema, request.params);
      const input = parseRequest(transitionDealSchema, request.body);
      response.status(200).json({
        data: await service.transitionDeal(
          workflowId,
          input,
          requireUserId(request),
          mutationAudit(request, 'deal.stage.update', 'deal', workflowId),
        ),
      });
    }),
  );

  registerList<WorkflowTaskResource>(
    router,
    security,
    '/workflow-tasks',
    'workflow_task.read',
    (tenant, status, limit) => service.listTasks(tenant, status, limit),
  );
  router.post(
    '/workflow-tasks',
    requirePermission('deals:write'),
    audited(security, 'workflow_task.create', 'workflow_task', true),
    asyncHandler(async (request: Request, response: Response<Item<WorkflowTaskResource>>) => {
      const input = parseRequest(createWorkflowTaskSchema, request.body);
      const item = await service.createTask(
        input,
        requireUserId(request),
        mutationAudit(request, 'workflow_task.create', 'workflow_task'),
      );
      response.status(201).location(`/v1/workflow-tasks/${item.taskId}`).json({ data: item });
    }),
  );
  router.patch(
    '/workflow-tasks/:workflowId',
    requirePermission('deals:write'),
    audited(security, 'workflow_task.update', 'workflow_task', true),
    asyncHandler(async (request: Request, response: Response<Item<WorkflowTaskResource>>) => {
      const { workflowId } = parseRequest(workflowIdParamsSchema, request.params);
      const input = parseRequest(updateWorkflowTaskSchema, request.body);
      response.status(200).json({
        data: await service.updateTask(
          workflowId,
          input,
          requireUserId(request),
          mutationAudit(request, 'workflow_task.update', 'workflow_task', workflowId),
        ),
      });
    }),
  );

  registerList<InvestmentReviewCaseResource>(
    router,
    security,
    '/investment-reviews',
    'investment_review.read',
    (tenant, status, limit) => service.listReviews(tenant, status, limit),
  );
  router.post(
    '/investment-reviews',
    requirePermission('properties:review'),
    audited(security, 'investment_review.create', 'investment_review', true),
    asyncHandler(
      async (request: Request, response: Response<Item<InvestmentReviewCaseResource>>) => {
        const input = parseRequest(createReviewCaseSchema, request.body);
        const item = await service.createReview(
          input,
          mutationAudit(request, 'investment_review.create', 'investment_review'),
        );
        response
          .status(201)
          .location(`/v1/investment-reviews/${item.reviewCaseId}`)
          .json({ data: item });
      },
    ),
  );
  router.patch(
    '/investment-reviews/:workflowId/decision',
    requirePermission('properties:review'),
    audited(security, 'investment_review.decide', 'investment_review', true),
    asyncHandler(
      async (request: Request, response: Response<Item<InvestmentReviewCaseResource>>) => {
        const { workflowId } = parseRequest(workflowIdParamsSchema, request.params);
        const input = parseRequest(decideReviewCaseSchema, request.body);
        response.status(200).json({
          data: await service.decideReview(
            workflowId,
            input,
            requireUserId(request),
            mutationAudit(request, 'investment_review.decide', 'investment_review', workflowId),
          ),
        });
      },
    ),
  );
}

function registerList<T>(
  router: Router,
  security: SecurityDependencies,
  path: string,
  action: string,
  read: (tenantId: string, status: string | undefined, limit: number) => Promise<T[]>,
): void {
  router.get(
    path,
    requirePermission('deals:read'),
    audited(security, action, path.slice(1)),
    asyncHandler(async (request: Request, response: Response<Collection<T>>) => {
      const { limit, status } = parseRequest(workflowListQuerySchema, request.query);
      const context = getSecurityContext(request)!;
      response.status(200).json({
        data: await read(context.tenantId, status, limit),
        meta: { limit },
      });
    }),
  );
}

function audited(
  security: SecurityDependencies,
  action: string,
  resourceType: string,
  transactionalSuccess = false,
) {
  return auditProtectedOperation(security.auditWriter, {
    action,
    resourceType,
    transactionalSuccess,
    resourceId: (request) => request.params.workflowId,
  });
}
