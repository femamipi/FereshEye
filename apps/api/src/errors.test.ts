import { describe, expect, it } from 'vitest';
import { ApiError, normalizeApiError } from './errors.js';

describe('database error normalization', () => {
  it('maps relational conflicts without exposing database details', () => {
    const error = normalizeApiError({
      code: '23503',
      detail: 'Key (property_id)=(secret) is not present',
    });

    expect(error).toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
      message: 'The request conflicts with the current resource state',
    });
    expect(error.details).toBeUndefined();
  });

  it('maps constraint violations and preserves explicit API errors', () => {
    expect(normalizeApiError({ code: '23514' })).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
    const explicit = new ApiError(404, 'NOT_FOUND', 'Missing');
    expect(normalizeApiError(explicit)).toBe(explicit);
  });
});
