import { describe, expect, it } from 'bun:test';
import { copyPasswordErrors, PASSWORD_FIELD, REPEAT_FIELD } from './password-errors';

describe('offline copy password errors', () => {
  it('names the minimum and how many characters were typed', () => {
    expect(copyPasswordErrors('sevench', 'sevench')).toEqual({
      [PASSWORD_FIELD]: 'Use at least 12 characters. You typed 7.',
    });
  });

  it('asks for each empty field', () => {
    expect(copyPasswordErrors('', '')).toEqual({
      [PASSWORD_FIELD]: 'Enter a password of at least 12 characters.',
      [REPEAT_FIELD]: 'Type the same password again.',
    });
  });

  it('refuses a mismatch and accepts twelve matching characters', () => {
    expect(copyPasswordErrors('twelve chars', 'twelve charz')).toEqual({
      [REPEAT_FIELD]: 'The two passwords are not the same.',
    });
    expect(copyPasswordErrors('twelve chars', 'twelve chars')).toEqual({});
  });
});
