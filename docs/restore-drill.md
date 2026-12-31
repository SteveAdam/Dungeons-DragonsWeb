# Restore drill (P7-2)

A backup is only a backup once it has been restored. This drill restores a real production backup into an empty
Supabase project and checks that it is all there. Do it once now, then after any big change to the schema, and at least
every few months. Record each drill in the table at the end.

## What a backup holds, and what it does not

Each backup (`scripts/backup-db.sh`, nightly and before every production migration) holds three dumps from the Supabase
CLI: the roles, the schema, and the data. That includes every table's rows, sign-in accounts (`auth.users`) and the
**list** of Storage files.

It does **not** hold, as Supabase's "Backup and Restore using the CLI" guide says:

- **the Storage files themselves** (map images, handouts): only their records. A restored project lists the maps but
  their images are missing. See [runbook.md](runbook.md), "Storage files";
- the Edge Functions (they are in this repository; a deploy puts them back);
- Auth settings and API keys (`supabase/auth/settings.json` and `pnpm auth:apply` put the settings back; the new
  project has its own keys);
- Realtime, database and project settings, and extensions enabled in the dashboard.

## Why an empty project, and why not staging itself

Supabase's guide restores into a project you have just created: the schema dump creates every table, so a project that
already has them (staging, through its migrations) refuses it. A plain Postgres database refuses it too: the dumps
need Supabase's own schemas (`auth`, `storage`, `extensions`). This was tried on 2026-12-29 with a local backup and a
bare database, and it stopped at `schema "extensions" does not exist`.

The Free plan allows **2 active projects**, and staging and production are both active. So for the drill, pause staging,
make a drill project, and delete it afterwards. Pausing keeps staging's data, and you can restore it (unpause) after.

## The drill

You need: Docker running, Git Bash (or WSL), the backup passphrase, and about 30 minutes.

1. **Get a backup.** GitHub → Actions → **Nightly backup** → the latest green run → Artifacts →
   `production-nightly-<date>` → download, then unzip it. You get `production-nightly-<date>.tar.gz.gpg`. To make a
   fresh one first, run the workflow by hand (**Run workflow**).
2. **Make room.** Supabase dashboard → staging → Project Settings → General → **Pause project**.
3. **Make the drill project.** New project, name `restore-drill`, same region as production, any database password
   (keep it until step 7). Wait until it is ready. Connect → **Session pooler** → copy the connection string and put
   the password in it.
4. **Restore.** In Git Bash, in the repository:

   ```bash
   TARGET_DB_URL='<the drill project session pooler URL>' PRODUCTION_PROJECT_REF=qdcnltbdkkrcukoiflnk \
     BACKUP_PASSPHRASE='<the passphrase>' bash scripts/restore-drill.sh ~/Downloads/production-nightly-<date>.tar.gz.gpg
   ```

   The script refuses a target that is production. It runs the guide's restore in one transaction: any error undoes
   all of it and prints psql's last lines. It prints how long each step took and the row counts below.

5. **Compare.** In production's SQL Editor, run:

   ```sql
   select 'auth.users', count(*) from auth.users union all
   select 'campaigns', count(*) from public.campaigns union all
   select 'members', count(*) from public.members union all
   select 'characters', count(*) from public.characters union all
   select 'maps', count(*) from public.maps union all
   select 'rolls', count(*) from public.rolls union all
   select 'storage.objects', count(*) from storage.objects;
   ```

   The counts should match the drill's, apart from rows made since the backup was taken.

6. **Look at one thing by hand.** In the drill project's Table Editor, open `campaigns` and check a campaign you know.
7. **Clean up.** Delete the `restore-drill` project (Project Settings → General → Delete project). Restore (unpause)
   staging. Delete the downloaded backup: it holds every user's data.
8. **Record it** below, with anything that went wrong and what you changed.

If the restore fails, the guide's troubleshooting covers the usual errors: `supabase_admin` ownership lines in
`schema.sql`, and the `cli_login_postgres` role grant in `roles.sql`. Fix the file you unpacked, not the backup, and say
so in the record.

## A real restore

The same steps, but the target becomes the new production: see [deploy.md](deploy.md), "Rollback". After it, point
the app at the restored project (its URL and publishable key in the `production` environment's variables, its database
URL in the secrets) and redeploy, and copy the Storage files back.

## Record

| Date       | Backup                              | Who    | Restore took                 | Counts matched | Notes                                                                                                                                                                                                                                                                                                           |
| ---------- | ----------------------------------- | ------ | ---------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-29 | local stack, made by `backup-db.sh` | Claude | backup 10 s; restore not run | n/a            | Rehearsal only. The backup script ran and checked its own output (roles 370 B, schema 726 KB, data 3.2 MB, encrypted 725 KB). Restoring into a bare Postgres database failed as expected (no `extensions` schema), which is why the drill uses an empty Supabase project. **The staging drill is still to do.** |
