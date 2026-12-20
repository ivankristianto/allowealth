import { describe, expect, it } from 'bun:test';
import { describeFailure, describeReadFailure, fieldMessages } from './settings-request.client';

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

describe('describeReadFailure', () => {
  it('uses plain words for each kind of failure and never the server text', () => {
    expect(describeReadFailure(0)).toBe('The server could not be reached. Check your connection.');
    expect(describeReadFailure(401)).toBe('Your session has ended. Sign in again to continue.');
    expect(describeReadFailure(403)).toBe('Your account is not allowed to see this.');
    expect(describeReadFailure(400)).toContain('could not be used');
    expect(describeReadFailure(500)).toBe('The server had a problem. Try again in a moment.');
    expect(describeReadFailure(502)).toBe(describeReadFailure(500));
  });
});

describe('fieldMessages', () => {
  it('keys the first message of each field by its name', () => {
    expect(
      fieldMessages([
        { path: ['default_real_return_pct'], message: 'Real return must be between 4 and 8' },
        { path: ['rates', '0', 'rate'], message: 'Rate must be greater than 0' },
        { path: ['rates', '1', 'rate'], message: 'A later one' },
        { path: [], message: 'No field' },
      ])
    ).toEqual({
      default_real_return_pct: 'Real return must be between 4 and 8',
      rate: 'Rate must be greater than 0',
    });
    expect(fieldMessages(undefined)).toEqual({});
  });
});
