# Runbook (P7-2)

What to do when something is wrong with the hosted app. [monitoring.md](monitoring.md) says what watches it, and
[deploy.md](deploy.md) how it is deployed and rolled back.

## When something is wrong: the checklist

1. **How bad is it?** Can players sign in? Can they open a campaign? Is it everyone, or one person? Is it production
   or only staging?
2. **Look before changing anything.**
   - UptimeRobot: is `health` failing, and since when? Open `https://<production id>.supabase.co/functions/v1/health`
     yourself: it says which part is down (`database` or `auth`).
   - Supabase status page (status.supabase.com) and Cloudflare's (cloudflarestatus.com): is it them?
   - Sentry: new errors since when, and in which release?
   - Supabase → Logs → Edge Functions: `"level":"error"` lines. A player's report may give you a request id
     (`x-request-id`).
   - GitHub → Actions: did a deploy just finish? Did the Nightly backup fail?
3. **Tell the players** if it lasts more than a few minutes (your Discord). Say what works and what does not.
4. **Stop the harm first.** If a deploy caused it, roll it back ([deploy.md](deploy.md), "Rollback") before looking for
   the cause. Closing sign-ups (`OPEN_SIGNUPS` = `false`, re-run the production job) keeps new people out.
5. **Fix**, then check: `health` is 200, a sign-in works, a campaign opens, a roll goes through.
6. **Write it down** afterwards: what happened, when, what you did, what would have caught it sooner. Add the lesson to
   this runbook.

## Common failures, and the first thing to do

### The Edge Functions keep restarting, or answer 5xx

Signs: rolls, character creation, level-ups, rests or combat fail with "Something went wrong on the server"; Sentry
shows failed function calls; `ops:report` shows errors per function.

1. Supabase → Edge Functions → the function → Logs. Find the `"level":"error"` lines: the `msg`, `error.name` and
   `error.message` say what broke.
2. If it started with a deploy, redeploy the previous commit's functions ([deploy.md](deploy.md), "Rollback").
3. Errors that name a missing column or function mean the functions are newer than the database: the migrations
   did not run. Re-run the production job, which applies them first.
4. `WORKER_LIMIT`, or the function killed for time or memory, means a request did too much. Find which, by its
   request id.
5. The Free plan's limits (500,000 function invocations a month, as its pricing page said on 2026-12-29): check
   Supabase → Usage.

### Realtime disconnects (people drop off, pings or reveals stop arriving)

1. The app reconnects by itself with a growing delay; the header's connection icon shows it. One person dropping is
   usually their network.
2. Everyone at once: Supabase's status page, then Supabase → Logs → Realtime.
3. A screen still out of date after the connection is back: reload it.
4. Realtime limits per plan (concurrent connections, messages): Supabase → Usage, and the current numbers on Supabase's
   pricing page.

### A migration fails in the production job

The job stops at "Apply the migrations to production". The steps after it did not run, so the site and functions are
still the old version. Migrations applied before the failed one stay applied: check which with
`pnpm exec supabase migration list --db-url "<production URL>"`.

1. Read the error in the job's log.
2. Fix forward: change or follow up the migration on a branch, check it against staging (the preview job), merge.
3. If data is damaged, restore from the backup the job took just before (`production-backup-<commit>`,
   [deploy.md](deploy.md), "Rollback").

### Storage errors (map images or handouts do not load or upload)

1. "Object not found": the file is missing, or its signed address has expired (reload the page). Supabase → Storage →
   the bucket: is the file there?
2. Uploads refused: the bucket's size limit or the plan's storage quota (Supabase → Usage).
3. CSP: images come from `https://<project>.supabase.co`. Browser console "Refused to load the image" means the build's
   policy names a different project.

### Storage files are not in the backups

The database backups hold the list of files, not the files ([restore-drill.md](restore-drill.md)). Until there is a
backup of the files, a lost Storage bucket means DMs upload their maps and handouts again. Keep your own copies of
maps you made.

### The Nightly backup fails, or has stopped running

- **Failed**: open the run. `BACKUP_PASSPHRASE is empty` or `SUPABASE_DB_URL is empty` means the `backup` environment's
  secrets are missing. A connection error: check the database URL (it changes when the database password does).
- **Stopped running**: in a public repository, GitHub switches scheduled workflows off after 60 days without activity.
  Actions → Nightly backup → **Enable workflow**. GitHub can also delay or drop a scheduled run when it is busy, so one
  missing night is not by itself a fault.
- A Free project is paused after a week without activity (Supabase's pricing page). A paused production project is
  restored from the dashboard.

## Rotating keys and secrets

Rotate a key at once if it may have leaked (pasted somewhere, committed, on a lost device), and when someone who had it
should no longer. Each GitHub secret is set under Settings → Environments → the environment.

| Key                       | Where it is made                                      | Where it is used                                              | After rotating                                                                                                     |
| ------------------------- | ----------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Database password         | Supabase → Project Settings → Database → Reset        | `SUPABASE_DB_URL` in `staging`, `production`, `backup`        | Update the URL in every environment that uses that project, then re-run a deploy and the backup to check.          |
| Secret (service role) key | Supabase → Project Settings → API Keys                | The Edge Functions (Supabase sets it), `srd:import` by hand   | Functions get the new key by themselves; nothing in GitHub holds it.                                               |
| Publishable key           | Supabase → Project Settings → API Keys                | `SUPABASE_PUBLISHABLE_KEY` variable, in every build           | Update the variable, re-run the deploy. Public by design: rotate if it was abused, not because it was seen.        |
| Supabase access token     | supabase.com → Account → Access Tokens                | `SUPABASE_ACCESS_TOKEN` in `staging` and `production`         | Make the new one, update both secrets, delete the old token.                                                       |
| `BACKUP_PASSPHRASE`       | You make it up                                        | `production` and `backup` environments                        | **Old backups still need the old passphrase**: keep it in your password manager until they have expired (30 days). |
| Cloudflare API token      | Cloudflare → My Profile → API Tokens                  | `CLOUDFLARE_API_TOKEN` in `staging` and `production`          | Roll it in Cloudflare, update both secrets.                                                                        |
| Discord client secret     | Discord Developer Portal → the app → OAuth2           | `DISCORD_CLIENT_SECRET`, applied by `pnpm auth:apply`         | Reset it, update the secret, re-run the deploy (it applies the Auth settings).                                     |
| Gmail app password (SMTP) | The sending Google account → Security → App passwords | Supabase (production) → Authentication → SMTP, dashboard only | Make a new app password, paste it into the SMTP settings, revoke the old one.                                      |
| `SENTRY_AUTH_TOKEN`       | Sentry → Settings → Auth Tokens                       | `staging` and `production`, source map upload                 | Make a new token, update both secrets, revoke the old one.                                                         |
| Sentry DSN                | Sentry → project → Client Keys                        | `SENTRY_DSN` variable, in every build                         | Public by design. If someone floods it, make a new key, update the variable, redeploy, disable the old key.        |

## Who to contact

There is no on-call team: the owner runs the app. For the services it runs on:

- **Supabase**: the dashboard's **Support** form (the Free plan's support is limited), and status.supabase.com.
- **Cloudflare Pages**: the Cloudflare dashboard's help, and cloudflarestatus.com.
- **GitHub Actions**: githubstatus.com.
- **Sentry, UptimeRobot**: their own sites' status and help pages.
- **Players**: the campaign's Discord.
