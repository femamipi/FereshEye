import type {
  AlertResource,
  AlertSubscriptionResource,
  AcquisitionSummaryResponse,
  ApiErrorResponse,
  AuthenticatedActorResponse,
  DealResource,
  InvestmentReviewCaseResource,
  LeadResource,
  PropertyResource,
  PropertySearchResponse,
  WorkflowCollectionResponse,
  WorkflowItemResponse,
  WorkflowTaskResource,
} from '@eagleeye/shared';

export class ApiClientError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
  ) {
    super(message);
  }
}

export interface InvestorApi {
  currentActor(signal?: AbortSignal): Promise<AuthenticatedActorResponse>;
  searchProperties(query: URLSearchParams, signal?: AbortSignal): Promise<PropertySearchResponse>;
  getProperty(propertyId: string, signal?: AbortSignal): Promise<{ data: PropertyResource }>;
  listAlerts(
    status?: string,
    signal?: AbortSignal,
  ): Promise<WorkflowCollectionResponse<AlertResource>>;
  updateAlert(
    alertId: string,
    input: { status: 'read' | 'dismissed'; expectedVersion: number },
  ): Promise<WorkflowItemResponse<AlertResource>>;
  listAlertSubscriptions(
    signal?: AbortSignal,
  ): Promise<WorkflowCollectionResponse<AlertSubscriptionResource>>;
  upsertAlertSubscription(input: {
    channel: 'in_app' | 'email' | 'webhook';
    destinationRef?: string | null;
    minimumSeverity: 'medium' | 'high' | 'critical';
    enabled: boolean;
  }): Promise<WorkflowItemResponse<AlertSubscriptionResource>>;
  listLeads(
    status?: string,
    signal?: AbortSignal,
  ): Promise<WorkflowCollectionResponse<LeadResource>>;
  updateLead(
    leadId: string,
    input: {
      status?: 'new' | 'qualified' | 'under_review' | 'dismissed';
      priority?: 'low' | 'medium' | 'high' | 'critical' | null;
      assignedToUserId?: string | null;
      dismissedReason?: string | null;
      expectedVersion: number;
    },
  ): Promise<WorkflowItemResponse<LeadResource>>;
  createDeal(
    leadId: string,
    input: { expectedLeadVersion: number; targetOfferPrice?: number | null },
  ): Promise<WorkflowItemResponse<DealResource>>;
  listDeals(
    status?: string,
    signal?: AbortSignal,
  ): Promise<WorkflowCollectionResponse<DealResource>>;
  transitionDeal(
    dealId: string,
    input: { expectedVersion: number; stage: DealResource['stage']; reason?: string | null },
  ): Promise<WorkflowItemResponse<DealResource>>;
  listTasks(
    status?: string,
    signal?: AbortSignal,
  ): Promise<WorkflowCollectionResponse<WorkflowTaskResource>>;
  createTask(input: {
    dealId?: string | null;
    propertyId?: string | null;
    title: string;
    priority?: 'low' | 'medium' | 'high' | 'critical' | null;
    dueAt?: string | null;
  }): Promise<WorkflowItemResponse<WorkflowTaskResource>>;
  updateTask(
    taskId: string,
    input: {
      status: WorkflowTaskResource['status'];
      expectedVersion: number;
      priority?: 'low' | 'medium' | 'high' | 'critical' | null;
      dueAt?: string | null;
    },
  ): Promise<WorkflowItemResponse<WorkflowTaskResource>>;
  listReviews(
    status?: string,
    signal?: AbortSignal,
  ): Promise<WorkflowCollectionResponse<InvestmentReviewCaseResource>>;
  decideReview(
    reviewId: string,
    input: {
      decision: 'approved' | 'rejected' | 'inspection_required';
      notes: string;
      expectedVersion: number;
    },
  ): Promise<WorkflowItemResponse<InvestmentReviewCaseResource>>;
  getAcquisitionSummary(signal?: AbortSignal): Promise<AcquisitionSummaryResponse>;
  exportCsv(
    kind: 'opportunities' | 'deals',
    query: URLSearchParams,
    signal?: AbortSignal,
  ): Promise<Blob>;
}

type TokenProvider = () => string | null;

export class HttpInvestorApi implements InvestorApi {
  public constructor(
    private readonly baseUrl: string,
    private readonly token: TokenProvider,
  ) {}

  public currentActor(signal?: AbortSignal) {
    return this.request<AuthenticatedActorResponse>('/auth/me', { signal });
  }

  public searchProperties(query: URLSearchParams, signal?: AbortSignal) {
    return this.request<PropertySearchResponse>(`/v1/properties/search?${query}`, { signal });
  }

  public getProperty(propertyId: string, signal?: AbortSignal) {
    return this.request<{ data: PropertyResource }>(`/v1/properties/${propertyId}`, { signal });
  }

  public listAlerts(status?: string, signal?: AbortSignal) {
    return this.list<AlertResource>('/v1/alerts', status, signal);
  }

  public updateAlert(
    alertId: string,
    input: { status: 'read' | 'dismissed'; expectedVersion: number },
  ) {
    return this.mutate<AlertResource>(`/v1/alerts/${alertId}`, 'PATCH', input);
  }

  public listAlertSubscriptions(signal?: AbortSignal) {
    return this.request<WorkflowCollectionResponse<AlertSubscriptionResource>>(
      '/v1/alert-subscriptions',
      { signal },
    );
  }

  public upsertAlertSubscription(input: {
    channel: 'in_app' | 'email' | 'webhook';
    destinationRef?: string | null;
    minimumSeverity: 'medium' | 'high' | 'critical';
    enabled: boolean;
  }) {
    return this.mutate<AlertSubscriptionResource>('/v1/alert-subscriptions', 'PUT', input);
  }

  public listLeads(status?: string, signal?: AbortSignal) {
    return this.list<LeadResource>('/v1/leads', status, signal);
  }

  public updateLead(
    leadId: string,
    input: {
      status?: 'new' | 'qualified' | 'under_review' | 'dismissed';
      priority?: 'low' | 'medium' | 'high' | 'critical' | null;
      assignedToUserId?: string | null;
      dismissedReason?: string | null;
      expectedVersion: number;
    },
  ) {
    return this.mutate<LeadResource>(`/v1/leads/${leadId}`, 'PATCH', input);
  }

  public createDeal(
    leadId: string,
    input: { expectedLeadVersion: number; targetOfferPrice?: number | null },
  ) {
    return this.mutate<DealResource>(`/v1/leads/${leadId}/deals`, 'POST', input);
  }

  public listDeals(status?: string, signal?: AbortSignal) {
    return this.list<DealResource>('/v1/deals', status, signal);
  }

  public transitionDeal(
    dealId: string,
    input: { expectedVersion: number; stage: DealResource['stage']; reason?: string | null },
  ) {
    return this.mutate<DealResource>(`/v1/deals/${dealId}/stage`, 'PATCH', input);
  }

  public listTasks(status?: string, signal?: AbortSignal) {
    return this.list<WorkflowTaskResource>('/v1/workflow-tasks', status, signal);
  }

  public createTask(input: {
    dealId?: string | null;
    propertyId?: string | null;
    title: string;
    priority?: 'low' | 'medium' | 'high' | 'critical' | null;
    dueAt?: string | null;
  }) {
    return this.mutate<WorkflowTaskResource>('/v1/workflow-tasks', 'POST', input);
  }

  public updateTask(
    taskId: string,
    input: {
      status: WorkflowTaskResource['status'];
      expectedVersion: number;
      priority?: 'low' | 'medium' | 'high' | 'critical' | null;
      dueAt?: string | null;
    },
  ) {
    return this.mutate<WorkflowTaskResource>(`/v1/workflow-tasks/${taskId}`, 'PATCH', input);
  }

  public listReviews(status?: string, signal?: AbortSignal) {
    return this.list<InvestmentReviewCaseResource>('/v1/investment-reviews', status, signal);
  }

  public decideReview(
    reviewId: string,
    input: {
      decision: 'approved' | 'rejected' | 'inspection_required';
      notes: string;
      expectedVersion: number;
    },
  ) {
    return this.mutate<InvestmentReviewCaseResource>(
      `/v1/investment-reviews/${reviewId}/decision`,
      'PATCH',
      input,
    );
  }

  public getAcquisitionSummary(signal?: AbortSignal) {
    return this.request<AcquisitionSummaryResponse>('/v1/reports/acquisition-summary', { signal });
  }

  public async exportCsv(
    kind: 'opportunities' | 'deals',
    query: URLSearchParams,
    signal?: AbortSignal,
  ): Promise<Blob> {
    const response = await this.fetch(`/v1/exports/${kind}.csv?${query}`, {
      signal,
      headers: { accept: 'text/csv' },
    });
    return response.blob();
  }

  private list<T>(path: string, status?: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ limit: '50' });
    if (status) query.set('status', status);
    return this.request<WorkflowCollectionResponse<T>>(`${path}?${query}`, { signal });
  }

  private mutate<T>(path: string, method: 'POST' | 'PUT' | 'PATCH', body: unknown) {
    return this.request<WorkflowItemResponse<T>>(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetch(path, init);
    return (await response.json()) as T;
  }

  private async fetch(path: string, init: RequestInit): Promise<Response> {
    const token = this.token();
    const headers = new Headers(init.headers);
    if (token) headers.set('authorization', `Bearer ${token}`);
    if (!headers.has('accept')) headers.set('accept', 'application/json');
    const response = await fetch(new URL(path, this.baseUrl), {
      ...init,
      headers,
      credentials: 'same-origin',
    });
    if (!response.ok) {
      const error = (await response.json().catch(() => null)) as ApiErrorResponse | null;
      throw new ApiClientError(
        response.status,
        error?.error.code ?? 'HTTP_ERROR',
        error?.error.message ?? 'The request could not be completed',
        error?.error.requestId,
      );
    }
    return response;
  }
}
