# Deployment (P7-1)

First time? Follow [setup-guide.md](setup-guide.md) step by step. This page is the reference.

## Environments

|             | Local                                     | Staging                                                                                            | Production                                                                                             |
| ----------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Supabase    | the Docker stack from `pnpm db:start`     | its own hosted project                                                                             | its own hosted project                                                                                 |
| Web app     | `pnpm dev` (http://localhost:5173)        | Cloudflare Pages: `pr-<n>.<PAGES_DOMAIN>` for each pull request, `staging.<PAGES_DOMAIN>` for main | Cloudflare Pages production (`<PAGES_DOMAIN>` or your own domain)                                      |
| Deployed by | nobody                                    | CI, automatically, after every check passes                                                        | CI, after every check passes **and** a reviewer approves the run                                       |
| Migrations  | `pnpm db:reset` / `supabase migration up` | `supabase db push` on every PR and every push to main                                              | `supabase db push`, after a backup                                                                     |
| CSP         | none (Vite dev server)                    | `enforce`                                                                                          | `report-only` until the reports are clean, then `enforce` ([security-headers.md](security-headers.md)) |
| Auth rules  | `supabase/config.toml`                    | `supabase/auth/settings.json` plus the environment's variables                                     | the same file, production's variables                                                                  |

The staging database is shared by every open pull request and by main. A PR's migrations reach staging before they reach
main. Keep migrations backward compatible (below), so two open PRs cannot break each other's previews.

## Where each key lives

Nothing secret is in the repository. `apps/web/.env` and `supabase/.env` are git-ignored. The web build only ever
receives the **publishable** key; `apps/web/build/deployConfig.ts` refuses to build with a secret or service-role key.

GitHub → the repository → Settings → Environments. There are two environments, `staging` and `production`, each with
these values:

| Name                       | Kind                        | Where to find it                                                                                                                        | Used for                                       |
| -------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `SUPABASE_PROJECT_REF`     | variable                    | Supabase → Project Settings → General → Project ID                                                                                      | CLI and Management API calls                   |
| `SUPABASE_URL`             | variable                    | `https://<project-ref>.supabase.co`                                                                                                     | the build, the CSP, the smoke test             |
| `SUPABASE_PUBLISHABLE_KEY` | variable                    | Supabase → Project Settings → API Keys → publishable key                                                                                | the build (public by design)                   |
| `SUPABASE_DB_URL`          | **secret**                  | Supabase → Connect → **Session pooler** connection string, with the database password filled in (percent-encode any special characters) | `db push`, the backup                          |
| `SUPABASE_ACCESS_TOKEN`    | **secret**                  | supabase.com → Account → Access Tokens                                                                                                  | functions deploy, Auth settings, verify:config |
| `CLOUDFLARE_API_TOKEN`     | **secret**                  | Cloudflare → My Profile → API Tokens → custom token with Account · Cloudflare Pages · Edit                                              | Pages deploys                                  |
| `CLOUDFLARE_ACCOUNT_ID`    | **secret**                  | Cloudflare dashboard → Account ID                                                                                                       | Pages deploys                                  |
| `PAGES_PROJECT`            | variable                    | the name you gave the Pages project                                                                                                     | Pages deploys                                  |
| `PAGES_DOMAIN`             | variable                    | the project's address as Wrangler printed it, e.g. `dnd-manager-cnm.pages.dev` (it can differ from the name)                            | the preview and staging addresses              |
| `DISCORD_CLIENT_ID`        | variable                    | Discord Developer Portal → the environment's application → OAuth2                                                                       | Auth settings                                  |
| `DISCORD_CLIENT_SECRET`    | **secret**                  | the same page, Reset Secret                                                                                                             | Auth settings                                  |
| `REDIRECT_URLS`            | variable                    | see [auth-production.md](auth-production.md)                                                                                            | Auth settings                                  |
| `OPEN_SIGNUPS`             | variable (optional)         | `true` (default) or `false`                                                                                                             | Auth settings: `false` closes sign-ups         |
| `CSP_MODE`                 | variable (optional)         | `enforce` or `report-only`                                                                                                              | the build and the smoke test                   |
| `SITE_URL`                 | variable, production only   | the production address, e.g. `https://<PAGES_DOMAIN>`                                                                                   | Auth settings, the smoke test                  |
| `STAGING_PROJECT_REF`      | variable, production only   | staging's project ref                                                                                                                   | verify:config                                  |
| `BACKUP_PASSPHRASE`        | **secret**, production only | a long passphrase you make up and keep in your password manager                                                                         | encrypting the backup                          |

The `production` environment has **Required reviewers** set (you), and only the `main` branch may deploy to it.

Each environment has its own Supabase access token, limited to chosen projects: staging's reaches only the staging
project, so a staging or preview job cannot touch production. Production's reaches production and staging, because
verify:config reads both. The approval gate guards the production token.

## The pipeline (`.github/workflows/ci.yml`)

Every push and every pull request runs the checks: format, lint, tokens, typecheck, unit tests, script tests, the
engine copy check, function checks and tests, the build and bundle budget, the database tests, and the e2e shards
(including the `csp` part). Then:

- **Pull request** (from this repository) → job `preview`, environment `staging`:
  1. `engine:check`: the functions' copy of the rules engine is current, or nothing is deployed.
  2. Migrations to staging.
  3. Edge Functions to staging.
  4. A staging build, deployed to Pages as branch `pr-<n>`.
  5. Smoke test of `https://pr-<n>.<PAGES_DOMAIN>`.
- **Push to main** → job `staging` (as above, plus the Auth settings; site `staging.<PAGES_DOMAIN>`), then
  job `production`, which **waits for the approval click**. Then:
  1. `engine:check`.
  2. An encrypted backup of the production database, kept 30 days as a workflow artifact.
  3. A dry run that lists the migrations to apply, then the migrations.
  4. Edge Functions, then Auth settings.
  5. A production build, deployed to Pages branch `main`.
  6. The smoke test: the sign-in page loads, an app route loads, headers are right, Supabase Auth health answers.
  7. `pnpm verify:config`.

`pnpm verify:config` reads both projects and fails if:

- any `public` table has row level security off;
- the two projects differ in policies (public and storage), table grants or function EXECUTE grants to
  `anon`/`authenticated`/`PUBLIC`, or applied migrations;
- either project's Auth settings differ from `supabase/auth/settings.json`.

When a PR with a migration is still open, staging is ahead of production and verify:config says so (`migrations: only in
staging`). Merge or revert that PR's migration on staging before you rely on the comparison.

### Why not connect the repository in the Pages dashboard

Pages can build from GitHub by itself (Git integration), but then Cloudflare builds and publishes every push on its own.
It would not wait for the tests, the migrations, the Edge Functions or the production approval. So a site could go live
calling a function or a column that isn't deployed yet. Cloudflare's docs also say a Git-integrated project
[cannot switch to Direct Upload later](https://developers.cloudflare.com/pages/configuration/git-integration/). So the
Pages project is a **Direct Upload** project, and only the jobs above publish to it. When you create it, pick "Upload
assets", not "Connect to Git".

## Expand, then contract

The web app, the Edge Functions and the database are deployed one after another, and a browser can hold an old copy of
the app for hours. So for a while **old code runs against the new schema**. Every migration must therefore be safe for the
code that is already live:

1. **Expand**: add things only. New tables, new nullable columns or columns with a default, new functions, new policies.
   Old code ignores them. Deploy.
2. **Migrate**: ship code that writes both the old and the new shape (or backfill with a migration). Deploy.
3. **Switch**: ship code that reads only the new shape. Deploy, and wait until old clients are gone (a day is plenty
   for this app).
4. **Contract**: a later migration drops the old column, table or function. Never in the same release as the switch.

Never in one migration: renaming or dropping a column or table that live code uses; making a column `not null` without a
default; changing a function's arguments in place (add a new function, move callers, then drop the old one); tightening a
policy that live code depends on, unless that is the point of the fix.

## Rollback

**Web app.** Cloudflare dashboard → Workers & Pages → the project → Deployments. Find the previous production deployment,
open its menu and choose **Rollback to this deployment**. This takes seconds and does not touch the database. Previous
deployments are kept (see the plan limits in the Cloudflare docs).

**Edge Functions.** Check out the previous good commit and run
`pnpm exec supabase functions deploy --use-api --project-ref <production ref>` (with `SUPABASE_ACCESS_TOKEN` set). Or
re-run the production job of that commit's workflow run, which redeploys its functions and site. Re-running also runs
`db push`, which does nothing if no new migrations exist.

**Database.** Migrations only go forward. To undo one, write a new migration that reverses it (fix forward) and deploy
it the normal way. If data was damaged, restore from the backup taken before the migration:

1. GitHub → the workflow run → Artifacts → `production-backup-<commit>`: download and unzip it.
2. `gpg --decrypt backup-<commit>.tar.gz.gpg > backup.tar.gz` (it asks for `BACKUP_PASSPHRASE`), then `tar -xzf backup.tar.gz`.
3. Restore into a **new** Supabase project first and check it; never straight over production. Run `psql "<new project's
session pooler URL>" -f backup/roles.sql`, then the same with `-f backup/schema.sql`, then with `-f backup/data.sql`.
   Supabase's guide "Backup and Restore using the CLI" covers the details.
4. When it is right, point production at the restored project, or copy the damaged tables back with `psql`.

Delete the downloaded backup when you are done: it holds every user's data.
