import { describe, expect, test } from 'bun:test';
import { errorFields } from './error-fields';
import { allowedAttributes } from './fields';

describe('allowedAttributes', () => {
  test('drops every field the event does not list', () => {
    const fields = { status: 200, amount: '918273.64', description: 'Zanzimark', operation: 'a.b' };

    expect(allowedAttributes('http.request', fields as never)).toEqual({
      'http.response.status_code': 200,
    });
  });

  test('drops values that do not have the shape of their field', () => {
    expect(
      allowedAttributes('operation.refused', {
        method: 'ZANZIMARK',
        route: '/accounts/Zanzi mark?token=x',
        workspaceId: 'zanzimark@leak.example',
        reasonCode: 'Zanzimark is too long',
        invalidFields: ['amount', 'Zanzimark'],
        status: '918273.64',
      })
    ).toEqual({ 'http.request.method': '_OTHER', 'allowealth.invalid_fields': ['amount'] });
  });

  test('keeps only listed effects that are a number or true or false', () => {
    const effects = { balance_updated: true, rows_changed: 'Zanzimark', balance: 918273 };

    expect(allowedAttributes('operation.completed', { effects: effects as never })).toEqual({
      'allowealth.effect.balance_updated': true,
    });
  });

  test('shortens token names and takes contact details and secrets out of them', () => {
    const nameOf = (tokenName: string) =>
      allowedAttributes('http.request', { tokenName })['allowealth.actor.token_name'];

    expect(nameOf('Assistant')).toBe('Assistant');
    expect(nameOf('Bot zanzimark@leak.example')).toBe('Bot [REDACTED]');
    expect(nameOf('at 203.0.113.77')).toBe('at [REDACTED]');
    expect(nameOf('see https://leak.example/zanzimark')).toBe('see [REDACTED]');
    expect(nameOf('aw_pat_zanzimark')).toBe('aw_pat_[REDACTED]');
    expect(nameOf('ghp_zanzimark0123456789abc')).toBe('[REDACTED]');
    expect(nameOf('leak.example/reset?token=zanzimark')).toBe('[REDACTED]');
    expect(nameOf('long name '.repeat(9))).toHaveLength(40);
  });
});

describe('errorFields', () => {
  test('keeps the type, code and stack of an error but no part of its message', () => {
    const cause = Object.assign(new Error('UNIQUE failed: Zanzimark'), {
      name: 'SQLiteError',
      code: 'SQLITE_CONSTRAINT_UNIQUE',
    });
    const error = new TypeError(
      'Zanzimark 918273.64\n    at Zanzimark (/app/src/lib/zanzimark.ts:1:1)',
      { cause }
    );

    const attributes = allowedAttributes('operation.failed', errorFields(error));

    expect(attributes).toMatchObject({
      'error.type': 'TypeError',
      'allowealth.error.cause_type': 'SQLiteError',
      'allowealth.error.code': 'SQLITE_CONSTRAINT_UNIQUE',
    });
    expect(attributes['exception.stacktrace']).toContain('src/lib/events/fields.test.ts:');
    expect(JSON.stringify(attributes)).not.toMatch(/zanzimark|918273/i);
    expect(JSON.stringify(attributes)).not.toContain(process.cwd());
  });

  test('sends no stack when the message was changed after the error was created', () => {
    const error = new Error('first Zanzimark\n    at Zanzimark (/app/src/zanzimark.ts:1:1)');
    expect(error.stack).toContain('Zanzimark');
    error.message = 'changed';

    expect(errorFields(error).stack).toBeUndefined();
  });

  test('sends no stack when the message was shortened after the error was created', () => {
    const error = new Error('first Zanzimark\n    at Zanzimark (/app/src/zanzimark.ts:1:1)');
    expect(error.stack).toContain('Zanzimark');
    error.message = 'first';

    expect(errorFields(error).stack).toBeUndefined();
  });

  test('says nothing about thrown values that are not errors', () => {
    expect(errorFields({ name: 'Zanzimark', message: '918273.64' })).toEqual({});
    expect(errorFields('Zanzimark')).toEqual({});
  });
});
