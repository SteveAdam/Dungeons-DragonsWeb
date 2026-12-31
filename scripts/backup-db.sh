#!/usr/bin/env bash
# P7-1/P7-2: an encrypted backup of a Supabase database: its roles, schema and data, dumped with the Supabase CLI,
# packed and encrypted with a passphrase only the owner has (AES-256, gpg). Used before every production migration
# (.github/workflows/ci.yml) and every night (.github/workflows/backup.yml). docs/restore-drill.md restores one.
#
#   SUPABASE_DB_URL=<session pooler URL> BACKUP_PASSPHRASE=… scripts/backup-db.sh <out.tar.gz.gpg>
#
# The repository is public, so its workflow artifacts and logs are treated as public too: nothing leaves this script
# unencrypted, and it prints only sizes and times. Before it finishes it decrypts what it wrote and checks that the
# three dumps are inside and not empty, so a backup that could not be restored fails here, not on the day it is needed.
set -euo pipefail

out="${1:?usage: scripts/backup-db.sh <out.tar.gz.gpg>}"
# gpg answers an empty passphrase with "Invalid passphrase", after all three dumps: say what is missing first
if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "::error::BACKUP_PASSPHRASE is empty: add it as a secret of this workflow's environment (docs/setup-guide.md)"
  exit 1
fi
if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "::error::SUPABASE_DB_URL is empty: add it as a secret of this workflow's environment (docs/setup-guide.md)"
  exit 1
fi

started=$(date +%s)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/backup"
pnpm exec supabase db dump --db-url "$SUPABASE_DB_URL" --role-only -f "$work/backup/roles.sql"
pnpm exec supabase db dump --db-url "$SUPABASE_DB_URL" -f "$work/backup/schema.sql"
# the two storage tables Supabase's "Backup and Restore using the CLI" guide leaves out of the data
pnpm exec supabase db dump --db-url "$SUPABASE_DB_URL" --data-only --use-copy \
  -x "storage.buckets_vectors" -x "storage.vector_indexes" -f "$work/backup/data.sql"
tar -czf "$work/backup.tar.gz" -C "$work" backup
gpg --batch --yes --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" \
  --symmetric --cipher-algo AES256 -o "$out" "$work/backup.tar.gz"

# the check: decrypt to a pipe, list the files with their sizes, and refuse an empty dump
listing=$(gpg --batch --quiet --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" --decrypt "$out" | tar -tvzf -)
for f in roles.sql schema.sql data.sql; do
  size=$(echo "$listing" | awk -v f="backup/$f" '$NF == f { print $3 }')
  if [ -z "$size" ] || [ "$size" -eq 0 ]; then
    echo "::error::the backup has no $f (or it is empty)"
    exit 1
  fi
  echo "$f: $size bytes"
done
echo "backup: $(wc -c <"$out") bytes encrypted, in $(($(date +%s) - started)) s"
