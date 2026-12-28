#!/usr/bin/env bash
# An empty Postgres on localhost:5432 (postgres / postgres) for a CI job.
# Not a workflow `services:` container: that can only name one registry.
set -euo pipefail
img=$("$(dirname "$0")/pull-postgres.sh" "${1:-17}")
docker run -d --name ci-postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 "$img" > /dev/null
# Over TCP: while it sets itself up it answers on its socket only, then restarts.
for _ in $(seq 1 60); do
  docker exec ci-postgres pg_isready -q -h 127.0.0.1 -U postgres && exit 0
  sleep 1
done
docker logs ci-postgres
exit 1
