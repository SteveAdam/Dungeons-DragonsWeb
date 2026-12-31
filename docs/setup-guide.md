# Setting up staging and production, for the first time (P7-1)

This guide takes you from nothing to a working preview for every pull request and a production site that deploys after
your approval. Do the steps in order. It takes about an hour. You need accounts at GitHub (you have one), Supabase,
Cloudflare and Discord. Free plans are enough to start; check each provider's current plan page for limits before you
invite people.

Keep a note open while you work, in your password manager, never in the repository. You will collect about fifteen
values. The names in `CAPITALS` are the names they get in GitHub.

---

## 1. Two Supabase projects

1. Sign in at supabase.com → **New project**. Name: `dnd-manager-staging`. Choose a strong **database password**, save
   it, and pick the region closest to your players.
2. Do it again for `dnd-manager-production`, with a **different** password.

   _You already have one hosted project (the one in `apps/web/.env`). You can reuse it as staging if its data doesn't
   matter. Production should start empty._

3. For **each** project, collect:
   - Project Settings → General → **Project ID**: `SUPABASE_PROJECT_REF`.
   - `https://<that id>.supabase.co`: `SUPABASE_URL`.
   - Project Settings → API Keys → the **publishable** key (`sb_publishable_…`): `SUPABASE_PUBLISHABLE_KEY`. Never
     copy the secret or service-role key into GitHub.
   - The **Connect** button at the top → **Session pooler** → the URI. Replace `[YOUR-PASSWORD]` with that project's
     database password. If the password has characters like `@`, `#` or `/`, percent-encode them (for example `@`
     becomes `%40`). This is `SUPABASE_DB_URL`. Use the session pooler: GitHub's runners cannot reach the direct
     address, which is IPv6.
4. Two access tokens (supabase.com → your avatar → **Account** → **Access Tokens** → Generate new token). A token can be
   limited to chosen projects, and a token without a project answers that project's function and Auth calls with
   `403 … necessary privileges`. So:
   - `github-deploy-staging`: the staging project only. This is staging's `SUPABASE_ACCESS_TOKEN`.
   - `github-deploy-production`: the production project **and** the staging project (verify:config reads staging to
     compare). This is production's `SUPABASE_ACCESS_TOKEN`.

   Check a token with `pnpm exec supabase projects list` after setting `$env:SUPABASE_ACCESS_TOKEN`: it lists the
   projects the token reaches.

## 2. Cloudflare Pages

1. Sign up at dash.cloudflare.com (Free plan).
2. On the dashboard's account home, copy the **Account ID**: `CLOUDFLARE_ACCOUNT_ID`.
3. My Profile → **API Tokens** → Create Token. Name `github-pages-deploy`. Under Policies pick **Start from scratch**
   (not one of the ready-made sets, which grant far more), then add the one permission **Cloudflare Pages → Edit**
   (type `Pages` in the permission search box; it sits under Developer Platform), for your own account. Expiration:
   1 year (set a reminder to make a new one). Create, then copy it: `CLOUDFLARE_API_TOKEN`. It is shown only once.
4. Create the Pages project once, from your own computer, in the repository folder. The CI then uploads to it. Use the
   token from step 3 rather than `wrangler login`: that sign-in asks for access to most of your account, and its
   callback on `localhost:8976` can fail in some browsers. Paste the token and Account ID in place of the placeholders
   (they stay in this PowerShell window only; close it afterwards).

   ```powershell
   $env:CLOUDFLARE_API_TOKEN = '<the token>'; $env:CLOUDFLARE_ACCOUNT_ID = '<the account id>'
   ```

   ```powershell
   pnpm dlx wrangler pages project create dnd-manager --production-branch=main
   ```

   If it asks to build esbuild or workerd, select neither and press Enter; neither is needed here.

   The name you gave is `PAGES_PROJECT` (here `dnd-manager`). Wrangler then prints the address, which can differ from
   the name: when `dnd-manager.pages.dev` is taken, Cloudflare adds a few letters (`dnd-manager-cnm.pages.dev`). That
   host, without `https://`, is `PAGES_DOMAIN`. Production lives at `https://<PAGES_DOMAIN>` (that is `SITE_URL`, unless
   you add your own domain later: Pages project → Custom domains), staging at `https://staging.<PAGES_DOMAIN>` and each
   pull request at `https://pr-<number>.<PAGES_DOMAIN>`.

## 3. Two Discord applications

At discord.com/developers/applications, make **New Application** twice: `DM Manager (staging)` and `DM Manager`.

For each: **OAuth2** → Redirects → add `https://<that environment's project id>.supabase.co/auth/v1/callback` → Save.
Then copy the **Client ID** (`DISCORD_CLIENT_ID`) and **Reset Secret** → copy (`DISCORD_CLIENT_SECRET`).

## 4. GitHub environments

In the repository on GitHub: **Settings → Environments → New environment**.

### `staging`

Add these under **Environment secrets**:

| Secret                  | Value                            |
| ----------------------- | -------------------------------- |
| `SUPABASE_DB_URL`       | staging's session pooler URI     |
| `SUPABASE_ACCESS_TOKEN` | the access token                 |
| `CLOUDFLARE_API_TOKEN`  | the Cloudflare token             |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID                   |
| `DISCORD_CLIENT_SECRET` | the staging Discord app's secret |

Add these under **Environment variables**:

| Variable                   | Value                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_PROJECT_REF`     | staging's project ID                                                                                                                      |
| `SUPABASE_URL`             | `https://<staging id>.supabase.co`                                                                                                        |
| `SUPABASE_PUBLISHABLE_KEY` | staging's publishable key                                                                                                                 |
| `PAGES_PROJECT`            | e.g. `dnd-manager`                                                                                                                        |
| `PAGES_DOMAIN`             | e.g. `dnd-manager-cnm.pages.dev` (the address Wrangler printed, without `https://`)                                                       |
| `DISCORD_CLIENT_ID`        | the staging Discord app's client ID                                                                                                       |
| `REDIRECT_URLS`            | `https://staging.dnd-manager-cnm.pages.dev/**,https://*.dnd-manager-cnm.pages.dev/**,http://localhost:5173/**` (with your `PAGES_DOMAIN`) |
| `CSP_MODE`                 | `enforce`                                                                                                                                 |

Leave **Deployment branches** at "No restriction": previews come from PR branches.

### `production`

1. Tick **Required reviewers** and add yourself. This is the approval click.
2. **Deployment branches and tags** → Selected branches → add `main`.
3. Add the same secrets as staging, but with production's values: `SUPABASE_DB_URL`, `SUPABASE_ACCESS_TOKEN`,
   `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and the production Discord app's `DISCORD_CLIENT_SECRET`. Also add
   `BACKUP_PASSPHRASE`: a long passphrase you make up. Without it the backups cannot be opened, so keep it in your
   password manager.
4. Add these variables:

| Variable                   | Value                                                 |
| -------------------------- | ----------------------------------------------------- |
| `SUPABASE_PROJECT_REF`     | production's project ID                               |
| `SUPABASE_URL`             | `https://<production id>.supabase.co`                 |
| `SUPABASE_PUBLISHABLE_KEY` | production's publishable key                          |
| `PAGES_PROJECT`            | the same name                                         |
| `PAGES_DOMAIN`             | the same address                                      |
| `SITE_URL`                 | `https://dnd-manager-cnm.pages.dev` (or your domain)  |
| `DISCORD_CLIENT_ID`        | the production Discord app's client ID                |
| `REDIRECT_URLS`            | `https://dnd-manager-cnm.pages.dev/**`                |
| `STAGING_PROJECT_REF`      | staging's project ID (verify:config compares the two) |
| `CSP_MODE`                 | `report-only` for now (step 7 switches it)            |
| `OPEN_SIGNUPS`             | `true` (set `false` to close sign-ups)                |

## 5. Load the SRD into both projects

**Not yet: wait until step 6 has deployed to that project.** Before that, the project has no tables and the import stops
with `Could not find the table 'public.srd_weapons'` (nothing is written).

The migrations create the tables, and the SRD rows come from `pnpm srd:import`. For each project, run this on your
machine with that project's URL and its **secret (service role)** key. The key is only used for this one command and
never goes into GitHub.

```powershell
$env:SRD_IMPORT_URL = "https://<project id>.supabase.co"; $env:SRD_IMPORT_SERVICE_KEY = "<secret key>"; pnpm srd:import
```

Do this after the first deploy has created the tables (step 6), then close the terminal so the key is gone.

## 6. The first deploys

1. **A preview.** Make a branch, change something small, push it, and open a pull request. When the checks are green,
   the `preview` job applies the migrations to staging, deploys the functions, deploys the site and smoke-tests it. Its
   address shows on the PR as a deployment: `https://pr-<number>.<PAGES_DOMAIN>`. Open it, create an account
   and confirm the email. Staging's built-in email sends only 2 emails an hour, so space your test sign-ups.
2. Run step 5 for staging now, so the preview has SRD content.
3. **Production.** Merge the PR. On main, the `staging` job runs, then `production` waits with **Review deployments**.
   Open the run in GitHub Actions → Review deployments → tick `production` → **Approve and deploy**. The job then backs
   up the database, applies the migrations, deploys the functions and Auth settings, deploys the site, smoke-tests it
   and runs verify:config.
4. Run step 5 for production.

## 7. Before you invite real players

1. **Custom SMTP** for production (Supabase → Authentication → Emails → SMTP Settings). Without it only 2 confirmation
   emails go out per hour. See [auth-production.md](auth-production.md).
2. **CSP to enforce.** Use production for a session: sign in, both sign-in methods, a campaign, a map with an image, 3D
   dice, music, a second person joining live. Then look at Supabase (production) → Edge Functions → `csp-report` →
   Logs. If there are no `csp violation` lines, set production's `CSP_MODE` to `enforce` and re-run the last production
   deploy (Actions → the run → Re-run all jobs). If there are lines, they say which directive blocked what. Add the
   source with a reason in `apps/web/build/deployConfig.ts` and `docs/security-headers.md`.
3. Run the P7-10 security audit.

## 8. Monitoring and backups (P7-2)

1. **Error tracking**: a Sentry project and its settings in both environments. See [monitoring.md](monitoring.md).
2. **Uptime**: an UptimeRobot monitor on the `health` function. See [monitoring.md](monitoring.md).
3. **Nightly backups**: Settings → Environments → **New environment** `backup`. Deployment branches → Selected
   branches → `main`. No reviewers: the nightly run must not wait for an approval. Add the secrets `SUPABASE_DB_URL`
   (production's, the same as in `production`) and `BACKUP_PASSPHRASE` (the same passphrase as in `production`). Then
   Actions → **Nightly backup** → Run workflow, and check that it is green and has an artifact.
4. **The restore drill**: [restore-drill.md](restore-drill.md).

## Checking that it all works

- A PR shows a preview address, and the preview signs in against staging.
- Production does not deploy until you approve it, and its job ends with "Smoke test … passed" and "verify:config
  passed".
- `pnpm smoke https://<PAGES_DOMAIN> --supabase <production SUPABASE_URL> --key <publishable key> --csp
report-only` passes from your own machine. Use `--csp enforce` after step 7.

If something fails, the step's log names the problem. The usual causes are a missing GitHub value (the build lists
them all), a database password that was not percent-encoded, or a Pages project name or address that doesn't match `PAGES_PROJECT` or `PAGES_DOMAIN`.
