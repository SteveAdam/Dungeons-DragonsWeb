// P7-1: what the sign-up form says when Supabase refuses a new account. Each environment sets its own password rules
// (docs/auth-production.md: production asks for more than the local stack), so a weak password is explained in the
// server's own words, which name the rule that was missed; anything else gets the general sentence.

export const SIGN_UP_FAILED = 'Could not create the account. Check the email address and choose a stronger password.';

export function signUpErrorText(error: { code?: string; message?: string; reasons?: unknown }): string {
  if (error.code === 'weak_password' && error.message) return `That password is too weak: ${error.message}`;
  if (error.code === 'signup_disabled') return 'New accounts are closed for now. Ask the DM for an invitation.';
  if (error.code === 'over_email_send_rate_limit') return 'Too many sign-ups just now. Try again in an hour.';
  return SIGN_UP_FAILED;
}
