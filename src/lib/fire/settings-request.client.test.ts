import { describe, expect, it } from 'bun:test';
import { describeFailure } from './settings-request.client';

describe('describeFailure', () => {
  it('names a permission failure whatever the server said', () => {
    expect(describeFailure(403, { error: { message: 'Forbidden' } })).toBe(
      'Your account is not allowed to change this.'
    );
  });

  it('prefers the first validation issue over the generic message', () => {
    const body = {
      error: {
        message: 'Validation failed',
        details: [{ message: 'Rate must be greater than 0' }, { message: 'Month must be YYYY-MM' }],
      },
    };

    expect(describeFailure(400, body)).toBe('Rate must be greater than 0');
  });

  it('falls back to the server message, then to a default', () => {
    expect(describeFailure(404, { error: { message: 'Exchange rate not found' } })).toBe(
      'Exchange rate not found'
    );
    expect(describeFailure(500, null)).toBe('The change could not be saved. Try again.');
    expect(describeFailure(401, null)).toBe('Your session has ended. Sign in again to continue.');
  });
});
