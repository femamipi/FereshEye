import { API_ERROR_CODES, type ApiErrorCode, type ApiErrorResponse } from '@eagleeye/shared';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly details?: unknown;

  public constructor(statusCode: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function toApiErrorResponse(error: ApiError, requestId: string): ApiErrorResponse {
  return {
    error: {
      code: error.code,
      message: error.message,
      requestId,
      ...(error.details === undefined ? {} : { details: error.details }),
    },
  };
}

export function notFound(message = 'Resource not found'): ApiError {
  return new ApiError(404, API_ERROR_CODES.NOT_FOUND, message);
}

export function unauthorized(message = 'Authentication required'): ApiError {
  return new ApiError(401, API_ERROR_CODES.UNAUTHORIZED, message);
}

interface DatabaseError {
  code?: unknown;
}

export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  const code =
    typeof error === 'object' && error !== null ? (error as DatabaseError).code : undefined;
  if (code === '23503' || code === '23505' || code === '23P01') {
    return new ApiError(
      409,
      API_ERROR_CODES.CONFLICT,
      'The request conflicts with the current resource state',
    );
  }
  if (code === '23502' || code === '23514' || code === '22003' || code === '22P02') {
    return new ApiError(
      400,
      API_ERROR_CODES.VALIDATION_ERROR,
      'The request violates a data constraint',
    );
  }

  return new ApiError(500, API_ERROR_CODES.INTERNAL_ERROR, 'Internal server error');
}
