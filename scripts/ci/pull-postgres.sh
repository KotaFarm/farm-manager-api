#!/usr/bin/env bash
# Pulls the official Postgres image and prints its name (the only line on
# stdout). Every registry sometimes refuses GitHub's shared runners (Docker
# Hub 429 on Dec 16 2026, Amazon's "Data limit exceeded" on Dec 28 2026), so
# it tries three that carry the same image, and goes round again.
#
#   img=$(scripts/ci/pull-postgres.sh [major])
set -uo pipefail
major=${1:-17}
for round in 1 2 3; do
  for registry in public.ecr.aws/docker/library mirror.gcr.io/library docker.io/library; do
    img="$registry/postgres:$major"
    if docker pull -q "$img" >&2; then
      echo "$img"
      exit 0
    fi
    echo "Could not pull $img" >&2
  done
  [ "$round" = 3 ] || sleep $((round * 20))
done
echo "::error::No registry gave us the Postgres image" >&2
exit 1
