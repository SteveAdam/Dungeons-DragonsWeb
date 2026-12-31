# Monitoring (P7-2)

What watches the hosted app, and how to set each part up. The runbook ([runbook.md](runbook.md)) says what to do when
one of them raises an alarm.

| What                  | Where                                                             | Tells you                                           |
| --------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| Errors in the browser | Sentry, free Developer plan (`apps/web/src/lib/monitoring*`)      | A player hit an error: where, in which release      |
| Edge Function logs    | Supabase → Edge Functions → a function → Logs                     | One JSON line per request, and every caught error   |
| Is the backend up     | UptimeRobot, free plan, calling the `health` function             | Email when the database or auth stops answering     |
| How the app is used   | `pnpm ops:report`                                                 | Connections, rolls, combat actions, errors, storage |
| Backups               | GitHub Actions, `Nightly backup` (`.github/workflows/backup.yml`) | A failed run means last night has no backup         |

The plans' terms were read from their own pages on 2026-12-29. Check them again before relying on a number:
Sentry's Developer plan had 5,000 errors, one user and a 30-day lookback. UptimeRobot's Free plan had 50 monitors
checked every 5 minutes, and allowed commercial use.

## Error tracking (Sentry)

The app loads Sentry's SDK as its own chunk once the page is idle, so the main bundle carries only a few hundred bytes
of it. Errors from before it loads are held and sent once it has loaded. Without `VITE_SENTRY_DSN` nothing loads and
nothing is sent: local builds and the tests never report.

**What is sent.** The error, its stack, the release (the commit, `VITE_RELEASE`), the environment (`staging` or
`production`), the browser, and the page's path. **What is not sent:**

- No user: no id, no email, no IP address (the SDK's `dataCollection` switches user info, cookies, headers, request
  bodies, query strings and local variables off).
- No console output (console breadcrumbs are dropped).
- No query strings or fragments on any address. A Discord sign-in returns its tokens in the fragment.
- Tokens, keys and email addresses are scrubbed out of every message again before sending (`monitoringSdk.ts`).
- No performance tracing and no session replay.

**Sample rate.** `SENTRY_SAMPLE_RATE` (0 to 1, default 1: every error). Lower it if the free quota runs out.

**Source maps.** The deploy jobs build with hidden source maps, upload them to Sentry for that release, then delete them
from `dist`. A CI step fails the deploy if a `.map` file is still there, so maps are never served. Sentry shows the
app's own code in stack traces; anyone opening the site sees only the minified bundle, as before.

### Setting it up

1. Make a free account at sentry.io and an organisation. Make one project, platform **Browser JavaScript**, named
   `dnd-manager`. One project serves both environments: the `environment` tag tells them apart.
2. Project settings → **Client Keys (DSN)**: copy the DSN. It is public by design: it only lets someone send events.
3. Settings → **Developer Settings → Organization Tokens** (or Auth Tokens): make a token for source map upload. It is
   a secret.
4. In GitHub, for **both** environments `staging` and `production`, add:
   - variables `SENTRY_DSN` (the DSN), `SENTRY_ORG` (the organisation's slug), `SENTRY_PROJECT` (`dnd-manager`),
     and optionally `SENTRY_SAMPLE_RATE`;
   - secret `SENTRY_AUTH_TOKEN` (the token).
5. In Sentry → project settings → **Security & Privacy**: keep **Data Scrubber** and **Use Default Scrubbers** on, and
   turn **Store IP addresses** off if it is shown. This is a second line behind the app's own scrubbing.
6. Push to main. The next staging deploy carries the DSN, and its CSP allows the DSN's ingest host (`connect-src`).

### The test error (acceptance 1)

Staging and development builds have a **Throw a test error** button in the header's menu (production builds leave it
out). On staging: sign in, press it, and within a minute Sentry shows "Test error from the DM Manager error check
(P7-2)". Check that the event's **release** is the commit staging was built from, its environment is `staging`, its
stack shows `TestErrorButton.tsx`, and it has no user, no email and no query string anywhere.

## Edge Function logs

Every function writes one JSON line per request through `supabase/functions/_shared/log.ts`:

```json
{
  "ts": "…",
  "level": "info",
  "fn": "roll",
  "request_id": "…",
  "msg": "request",
  "campaign_id": "…",
  "method": "POST",
  "status": 200,
  "ms": 84
}
```

- `level` is `info` for answers under 400, `warn` for 4xx, `error` for 5xx and for every caught error.
- `request_id` is also sent back to the browser as `x-request-id`.
- `campaign_id` is read from the request's `campaignId` when there is one. Nothing else from the body is read.
- Only ids, numbers and short strings are logged. An object or an array is written as `[not logged]`, so a row, a
  request or a DM's note cannot end up in the logs by accident. Strings are redacted: tokens, keys, email addresses,
  the values Postgres quotes in errors (`Key (name)=(…)`), and query strings on addresses.

To find one request: Supabase → Logs → Edge Functions, and search for its request id.

## Uptime (UptimeRobot)

The `health` function answers `200 {"status":"ok","database":"ok","auth":"ok","ms":…}` when the database and auth both
answer within 5 seconds each, and `503` otherwise. It is public, so it says only up or down: never why, never a count.
The reason goes to the function's own logs.

1. Make a free account at uptimerobot.com.
2. **New monitor**: type HTTP(s), URL `https://<production project id>.supabase.co/functions/v1/health`, interval 5
   minutes. Alert contact: your email.
3. To alert only after **two failures in a row**, look in the monitor's advanced settings for the number of failed checks
   before an alert, and set it to 2. I could not confirm from UptimeRobot's pricing page that the Free plan has this
   setting. If it does not, the monitor alerts on the first failure, and a second check 5 minutes later shows whether it
   lasted.
4. Optionally a second monitor for staging.

Discord alerts: UptimeRobot's pricing page lists Discord among its integrations, but did not show whether it is in
the Free plan's 5 integrations. If it is, add a Discord webhook as a second alert contact.

**Acceptance 2.** Stop the function and see the alert. Do it on **staging**, with a staging monitor: delete the function
with `pnpm exec supabase functions delete health --project-ref <staging ref>`, so its address stops answering 200 and
the monitor counts it as down. Wait for the alert email (two checks, about 10 minutes, if step 3's setting exists),
then put it back with `pnpm exec supabase functions deploy health --use-api --project-ref <staging ref>`. The next
staging deploy would also put it back.

## `pnpm ops:report`

```powershell
$env:SUPABASE_ACCESS_TOKEN = "<token>"; $env:SUPABASE_PROJECT_REF = "<project id>"; pnpm ops:report
```

Add `-- --hours 6` for a shorter period (at most 24, the most Supabase's logs API answers in one query). It prints:

- **Connections per campaign**: members seen in the last 6 minutes ("here now") and over the period. The app notes
  `members.last_seen_at` when someone opens a campaign live and every 5 minutes while it stays open.
- **Rolls per hour** and **combat actions per hour** (UTC).
- **Edge Functions**: calls and errors (answers of 500 and up) per function, from the function logs.
- **Storage**: the database's size and each bucket's file count and size.

Campaigns are listed by id only. The queries read counts, never what anyone wrote, and are sent read-only. The token
needs access to the project's database and analytics logs. Close the terminal afterwards so the token is gone.
