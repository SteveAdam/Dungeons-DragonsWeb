# Production Auth configuration (P7-1)

The hosted projects' Auth settings are kept as code. On every push to main, `pnpm auth:apply` writes them through the
Management API (`PATCH /v1/projects/{ref}/config/auth`): to staging in the `staging` job, to production after approval.
`pnpm verify:config` then checks both projects still match. A change made by hand in the dashboard is undone by the next
deploy, and verify:config reports it before that.

The shared rules are in `supabase/auth/settings.json`. Per-environment values come from the GitHub environment
([deploy.md](deploy.md#where-each-key-lives)). The local stack keeps its own easier settings in `supabase/config.toml`:
no email confirmation, 6-character passwords. That keeps tests and the seed simple.

## The settings

| Setting                              | Value                                                             | Why                                                                                                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `site_url`                           | staging: `https://staging.<PAGES_DOMAIN>`; production: `SITE_URL` | Where confirmation and reset emails send people.                                                                                                                                           |
| `uri_allow_list`                     | `REDIRECT_URLS` (see below)                                       | The only addresses sign-in may return to.                                                                                                                                                  |
| `mailer_autoconfirm`                 | `false`                                                           | **Email confirmation is on**: a new account must click the link before it can sign in. The sign-up form then says "Check your email to confirm the account".                               |
| `mailer_secure_email_change_enabled` | `true`                                                            | Changing the email needs confirming from both the old and the new address.                                                                                                                 |
| `external_email_enabled`             | `true`                                                            | Email and password sign-in.                                                                                                                                                                |
| `external_discord_enabled`           | `true`                                                            | Sign in with Discord; client id from `DISCORD_CLIENT_ID`, secret from `DISCORD_CLIENT_SECRET`.                                                                                             |
| `external_phone_enabled`             | `false`                                                           | The app has no phone sign-in.                                                                                                                                                              |
| `external_anonymous_users_enabled`   | `false`                                                           | No anonymous accounts.                                                                                                                                                                     |
| `security_manual_linking_enabled`    | `false`                                                           | Identities are not linked by hand.                                                                                                                                                         |
| `password_min_length`                | `10`                                                              | App rule.                                                                                                                                                                                  |
| `password_required_characters`       | lower case, upper case and digits                                 | App rule: Supabase's middle option. A refused password is explained in the server's own words (`apps/web/src/auth/signUpError.ts`).                                                        |
| `disable_signup`                     | `true` when `OPEN_SIGNUPS` is `false`                             | **The switch for closing sign-ups**: set the production variable `OPEN_SIGNUPS` to `false` and deploy. Existing users can still sign in; new people see "New accounts are closed for now". |
| `rate_limit_otp`                     | `30`                                                              | Sign-ups, recovery and resends per IP address per 5 minutes (Supabase's default, pinned so a change shows up).                                                                             |
| `rate_limit_verify`                  | `30`                                                              | Email link verifications per IP per 5 minutes.                                                                                                                                             |
| `rate_limit_token_refresh`           | `150`                                                             | Password sign-ins and token refreshes per IP per 5 minutes. Failed sign-ins count.                                                                                                         |
| `rate_limit_anonymous_users`         | `30`                                                              | Pinned although anonymous sign-ins are off.                                                                                                                                                |

The rate limit meanings come from Supabase's "Auth rate limits" page. Check it before changing a value.

### Email sending: one setting to make before real users

Supabase's built-in email provider sends **2 emails per hour** for the whole project, on every plan (Supabase docs,
"Auth rate limits"). That is fine for staging, but with email confirmation on, a third sign-up in an hour gets no
email. Before inviting real users to production, set up custom SMTP: Supabase → Authentication → Emails → SMTP Settings.

Production sends through a Gmail account kept only for the app, with an app password (Google account → Security →
2-Step Verification on → App passwords): host `smtp.gmail.com`, port `465`, the account's address as both username
and sender. The app password lives only in Supabase. A domain of our own and a transactional provider can replace it
later, if mail starts landing in spam or the group grows.

SMTP and `rate_limit_email_sent` are set in the dashboard, not in `supabase/auth/settings.json`. The deploy only changes
the keys that file lists, so it leaves them alone, and staging (which has no SMTP) keeps the built-in limit.

## Redirect URLs

`REDIRECT_URLS` is a comma-separated list. `**` matches any path.

- **Staging:** `https://staging.<PAGES_DOMAIN>/**,https://*.<PAGES_DOMAIN>/**,http://localhost:5173/**`
  (every PR preview, plus local development against staging if you ever need it).
- **Production:** `https://<PAGES_DOMAIN>/**`. Add `https://<your-domain>/**` too if you use your own domain,
  and set `SITE_URL` to it.

The app sends people back to `window.location.origin` plus the page they came from, so the list only needs origins.

## Discord

Make **two** Discord applications (Developer Portal → New Application), one for staging and one for production, so a
staging secret never works in production. For each:

- OAuth2 → Redirects: add `https://<that environment's project-ref>.supabase.co/auth/v1/callback`.
- Copy the Client ID into `DISCORD_CLIENT_ID` and the Client Secret into `DISCORD_CLIENT_SECRET` in the matching GitHub
  environment.
- The app asks for the scopes `identify guilds` (`apps/web/src/auth/LoginPage.tsx`).

## Checking it by hand

```bash
SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… SITE_URL=… REDIRECT_URLS=… DISCORD_CLIENT_ID=… pnpm auth:check
```

It prints each setting that differs. Secrets are never compared or printed.
