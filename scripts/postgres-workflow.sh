#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-workflow}" in
  workflow|recovery) suite=PostgresWorkflowIT ;;
  durability) suite=OtpAndStorageIT ;;
  onboarding) suite=ProductionOnboardingIT ;;
  email) suite=EmailIdentityIntegrationTest,EmailIdentityMigrationTest,EmailIdentityPostgresIT ;;
  fulfillment) suite=FulfillmentIntegrationTest; export PILOT_DB_USER=postgres PILOT_DRIVER=org.postgresql.Driver ;;
  pilot) suite=SponsorPilotIntegrationTest; export PILOT_DB_USER=postgres PILOT_DRIVER=org.postgresql.Driver ;;
  clarification) suite=ClarificationPostgresIT ;;
  publication) suite=PublicationPostgresIT ;;
  followup) suite=ChallengeFollowUpPostgresIT ;;
  matching) suite=MatchingPerformanceTest,AnalyticsServiceTest ;;
  *) echo "Usage: $0 [workflow|matching|durability|onboarding|email|recovery|clarification|publication|pilot|fulfillment|followup]" >&2; exit 2 ;;
esac

# Publish only on loopback. Docker assigns the port and owns this disposable database.
export POSTGRES_PASSWORD
POSTGRES_PASSWORD=$(openssl rand -hex 24)
container=$(docker run -d --rm -e POSTGRES_PASSWORD -e POSTGRES_DB=sih_workflow_test \
  -p 127.0.0.1::5432 postgres:16)
trap 'docker stop "$container" >/dev/null' EXIT
for ((i=0; i<60; i++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d sih_workflow_test >/dev/null; then break; fi
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d sih_workflow_test
address=$(docker port "$container" 5432/tcp)
# Prod-profile workflow tests require a private attachment root.
export UPLOAD_DIR
work=$(mktemp -d)
UPLOAD_DIR="$work/uploads"
mkdir -m 700 "$UPLOAD_DIR"
trap 'docker stop "$container" >/dev/null; rm -rf "$work"' EXIT
export WORKFLOW_PG_URL="jdbc:postgresql://${address}/sih_workflow_test"
if [[ ${1:-workflow} == email ]]; then
  export EMAIL_TEST_POSTGRES=1 DB_URL="$WORKFLOW_PG_URL" DB_USERNAME=postgres DB_PASSWORD="$POSTGRES_PASSWORD"
fi
mvn -f core-platform/pom.xml -Dtest="$suite" test

if [[ ${1:-workflow} == recovery ]]; then
  # The fixture application has exited, so the database and upload snapshot share a cutoff.
  umask 077
  sql() { docker exec "$container" psql -XAt -v ON_ERROR_STOP=1 -U postgres -d "$1" -c "$2"; }
  manifest() {
    for table in project challenge challenge_event notification; do
      sql "$1" "SELECT row_to_json(t) FROM $table t ORDER BY id" > "$work/$1-$table"
      test -s "$work/$1-$table"
    done
  }
  manifest sih_workflow_test
  docker exec "$container" pg_dump -Fc -U postgres sih_workflow_test > "$work/db.dump"
  tar -C "$work" -cf "$work/uploads.tar" uploads
  mv "$UPLOAD_DIR" "$work/source-uploads"
  SECONDS=0
  docker exec "$container" createdb -U postgres restored
  docker exec -i "$container" pg_restore --exit-on-error -U postgres -d restored < "$work/db.dump"
  tar -C "$work" -xpf "$work/uploads.tar"
  manifest restored
  for table in project challenge challenge_event notification; do
    cmp "$work/sih_workflow_test-$table" "$work/restored-$table"
  done
  sql restored 'SELECT photo_path FROM challenge WHERE photo_path IS NOT NULL ORDER BY id' > "$work/paths"
  test "$(wc -l < "$work/paths")" -eq 2
  while IFS= read -r path; do
    [[ "$path" == "$UPLOAD_DIR"/attachment-* ]]
    cmp "$path" "$work/source-uploads/${path##*/}"
  done < "$work/paths"
  python3 -c 'import pathlib,sys; p=pathlib.Path(sys.argv[1]); assert p.stat().st_mode & 0o777 == 0o700; assert all(f.stat().st_mode & 0o077 == 0 for f in p.iterdir())' "$UPLOAD_DIR"
  echo "Verified restored project, challenge, event and notification rows and both private uploads in ${SECONDS}s"
fi
