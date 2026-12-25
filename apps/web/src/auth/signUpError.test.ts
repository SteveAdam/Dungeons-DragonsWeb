import { describe, expect, it } from 'vitest';
import { SIGN_UP_FAILED, signUpErrorText } from './signUpError';

describe('signUpErrorText', () => {
  it('passes on the server’s reason for a weak password', () => {
    expect(
      signUpErrorText({ code: 'weak_password', message: 'Password should contain at least one character of each: …' }),
    ).toBe('That password is too weak: Password should contain at least one character of each: …');
  });

  it('explains closed sign-ups and the email limit', () => {
    expect(signUpErrorText({ code: 'signup_disabled', message: 'Signups not allowed' })).toMatch(/closed for now/);
    expect(signUpErrorText({ code: 'over_email_send_rate_limit' })).toMatch(/Try again in an hour/);
  });

  it('falls back to the general sentence', () => {
    expect(signUpErrorText({ code: 'weak_password' })).toBe(SIGN_UP_FAILED);
    expect(signUpErrorText({ message: 'boom' })).toBe(SIGN_UP_FAILED);
  });
});
