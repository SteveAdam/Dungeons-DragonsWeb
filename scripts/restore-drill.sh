#!/usr/bin/env bash
# P7-2: the restore drill (docs/restore-drill.md). Restores one encrypted backup (scripts/backup-db.sh) into an EMPTY
# Supabase project with the command from Supabase's "Backup and Restore using the CLI" guide, times each step, and
# prints row counts to compare with production.
#
#   TARGET_DB_URL=<the drill project's session pooler URL> PRODUCTION_PROJECT_REF=<ref> BACKUP_PASSPHRASE=… \
#     bash scripts/restore-drill.sh <backup.tar.gz.gpg>
#
# It refuses a target whose address holds the production project's ref: the drill never writes to production. psql
# runs from Docker's official postgres image, so nothing but Docker (which the Supabase CLI needs anyway) is installed.
set -euo pipefail

backup="${1:?usage: bash scripts/restore-drill.sh <backup.tar.gz.gpg>}"
: "${TARGET_DB_URL:?TARGET_DB_URL is not set (the empty drill project)}"
: "${PRODUCTION_PROJECT_REF:?PRODUCTION_PROJECT_REF is not set (so the drill can refuse to touch production)}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is not set}"
if [[ "$TARGET_DB_URL" == *"$PRODUCTION_PROJECT_REF"* ]]; then
  echo "refused: TARGET_DB_URL is the production project. The drill restores into an empty project only."
  exit 1
fi
PSQL_IMAGE="${PSQL_IMAGE:-postgres:17}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
step() { printf '%-28s %4s s\n' "$1" "$2"; }

t0=$(date +%s)
gpg --batch --quiet --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" --decrypt "$backup" | tar -xzf - -C "$work"
t1=$(date +%s)
step "decrypt and unpack" $((t1 - t0))

# Git Bash on Windows: Docker needs a Windows path for the folder, and the container's own path left alone
mount="$work/backup"
command -v cygpath >/dev/null && mount=$(cygpath -w "$mount")
psql_in_docker() {
  MSYS_NO_PATHCONV=1 docker run --rm -i -v "$mount:/backup:ro" "$PSQL_IMAGE" psql "$@"
}

# the guide's restore, in one transaction: any error undoes all of it
psql_in_docker \
  --single-transaction \
  --variable ON_ERROR_STOP=1 \
  --file /backup/roles.sql \
  --file /backup/schema.sql \
  --command 'SET session_replication_role = replica' \
  --file /backup/data.sql \
  --dbname "$TARGET_DB_URL" >"$work/restore.log" 2>&1 || {
  echo "the restore failed; the last lines psql printed:"
  tail -20 "$work/restore.log"
  exit 1
}
t2=$(date +%s)
step "restore (roles, schema, data)" $((t2 - t1))

echo
echo "Rows in the restored project (compare with the same query on production, docs/restore-drill.md):"
psql_in_docker --dbname "$TARGET_DB_URL" --no-psqlrc --quiet --tuples-only --command "
  select format('%-22s %s', t, n) from (values
    ('auth.users', (select count(*) from auth.users)),
    ('campaigns', (select count(*) from public.campaigns)),
    ('members', (select count(*) from public.members)),
    ('characters', (select count(*) from public.characters)),
    ('maps', (select count(*) from public.maps)),
    ('rolls', (select count(*) from public.rolls)),
    ('storage.objects', (select count(*) from storage.objects))
  ) as c(t, n)"
step "total" $(($(date +%s) - t0))
