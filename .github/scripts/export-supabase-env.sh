#!/usr/bin/env bash
# Gives later steps the address and keys of the local Supabase stack that is running on this runner.
# Every value is masked in the log before it is used.
set -euo pipefail

# Its own error text is dropped, because it could hold a key.
status=$(supabase status --output json 2> /dev/null) || {
  echo "::error::supabase status failed, so later steps would have no address or keys. Is the stack running?"
  exit 1
}

export_value() {
  local name=$1 field=$2 value
  value=$(jq --exit-status --raw-output --arg field "$field" '.[$field]' <<< "$status") || {
    echo "::error::supabase status has no $field, which $name needs"
    exit 1
  }
  echo "::add-mask::$value"
  echo "$name=$value" >> "$GITHUB_ENV"
}

export_value NEXT_PUBLIC_SUPABASE_URL API_URL
export_value NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY PUBLISHABLE_KEY
export_value SUPABASE_SECRET_KEY SECRET_KEY
export_value SUPABASE_DB_URL DB_URL

# Not masked: masking "1" would blank every 1 in the log.
echo "SUPABASE_LOCAL=1" >> "$GITHUB_ENV"
