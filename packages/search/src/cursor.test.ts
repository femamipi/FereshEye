import { describe, expect, it } from 'vitest';
import { SearchCursorCodec } from './cursor.js';

describe('SearchCursorCodec', () => {
  const codec = new SearchCursorCodec('a-production-grade-test-secret-with-32-bytes');

  it('round-trips bounded search-after values', () => {
    expect(
      codec.decode(codec.encode([84.2, 'property-id'], { state: 'LA' }), { state: 'LA' }),
    ).toEqual([84.2, 'property-id']);
  });

  it('rejects tampering and weak signing keys', () => {
    const cursor = codec.encode([84.2, 'property-id'], { state: 'LA' });
    expect(() => codec.decode(`${cursor.slice(0, -1)}x`, { state: 'LA' })).toThrow(
      'Invalid search cursor',
    );
    expect(() => codec.decode(cursor, { state: 'CA' })).toThrow('Invalid search cursor');
    expect(() => new SearchCursorCodec('short')).toThrow('at least 32 bytes');
  });
});
