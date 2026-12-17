#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

frontend_port=${SIH_EMAIL_FRONTEND_PORT:-5174}
backend_port=${SIH_EMAIL_BACKEND_PORT:-8086}
smtp_port=${SIH_EMAIL_SMTP_PORT:-8026}
origin="http://localhost:$frontend_port"

if [[ ! -f frontend/node_modules/vite/bin/vite.js ]]; then
  echo "Install frontend dependencies with npm ci in frontend/." >&2
  exit 1
fi
python3.11 -c 'import smtpd' 2>/dev/null || {
  echo "Python 3.11 with smtpd is required for local mail capture." >&2
  exit 1
}

mvn -f core-platform/pom.xml -DskipTests package

umask 077
run_dir=$(mktemp -d "${TMPDIR:-/tmp}/sih-dev-email.XXXXXX")
# A later Maven package can overwrite a running Spring Boot JAR.
cp core-platform/target/core-platform-0.0.1-SNAPSHOT.jar "$run_dir/core.jar"
pids=()
stop_services() {
  for pid in "${pids[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait
  rm -f "$run_dir/core.jar"
}
trap stop_services EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

python3.11 -u -m smtpd -n -c DebuggingServer "127.0.0.1:$smtp_port" > "$run_dir/mail.log" 2>&1 &
pids+=("$!")

SPRING_PROFILES_ACTIVE=dev SERVER_ADDRESS=127.0.0.1 SERVER_PORT="$backend_port" \
  SPRING_DATASOURCE_URL="jdbc:h2:mem:sih;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE" \
  SPRING_DATASOURCE_USERNAME=sa SPRING_DATASOURCE_PASSWORD="" SPRING_DATASOURCE_DRIVER_CLASS_NAME=org.h2.Driver \
  UPLOAD_DIR="$run_dir/uploads" CORS_ALLOWED_ORIGINS="$origin" \
  EMAIL_AUTH_ENABLED=true EMAIL_FROM=pilot@example.invalid EMAIL_PUBLIC_ORIGIN="$origin" \
  SPRING_MAIL_HOST=127.0.0.1 SPRING_MAIL_PORT="$smtp_port" EMAIL_SMTP_AUTH=false EMAIL_SMTP_STARTTLS=false \
  "${JAVA_HOME:+$JAVA_HOME/bin/}java" -jar "$run_dir/core.jar" > "$run_dir/core.log" 2>&1 &
pids+=("$!")

cd frontend
VITE_EMAIL_AUTH_ENABLED=true VITE_API_URL="http://127.0.0.1:$backend_port" \
  node node_modules/vite/bin/vite.js --host localhost --port "$frontend_port" --strictPort > "$run_dir/vite.log" 2>&1 &
pids+=("$!")

printf 'Email login: %s/login\nPrivate logs: %s\n' "$origin" "$run_dir"
while true; do
  for pid in "${pids[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "A service stopped. Check the logs in $run_dir." >&2
      exit 1
    fi
  done
  sleep 1
done
