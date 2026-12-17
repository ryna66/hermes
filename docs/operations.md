# SIH26043 development and operations reference

For the local demo on macOS, Windows or Linux, follow the [quick start](../README.md#run-locally). The commands in this reference use a POSIX shell.

A platform connecting citizens, universities, industry and government to address community problems. Citizens report issues, administrators review and assign them, university teams develop solutions, industry and CSR partners pledge support, and government tracks deployment and impact.

## Features

- Citizen reports with location, private photo/audio attachments, reviewed transcripts and status tracking.
- Public report explorer with district, category and status filters and lifecycle timelines for validated reports.
- Separate recording consent, transcript publication and private correction or withdrawal requests with audited moderation.
- Administrative moderation, private citizen clarification, duplicate review and merging, university matching and account provisioning.
- University assignment inbox, proposal drafting and review, faculty teams, project milestones and next-action guidance.
- Sponsor-backed projects with university estimates, sponsor offers and scope approval before assignment.
- Industry project discovery and funding, in-kind and mentorship pledges, with delivery installments and university receipts.
- Government dashboards for reports, participation, funding and outcomes, plus private follow-up on persistent or recurring deployed issues.
- OTP login, opt-in email onboarding with partner approval, JWT authentication, role-based access and in-app notifications.
- Responsive pages for public browsing and all five roles, with keyboard navigation and accessible forms and tables.

Reports follow an enforced lifecycle:

```text
SUBMITTED → VALIDATED → CATEGORIZED → ASSIGNED → PROPOSAL_CREATED
    → INDUSTRY_CONNECTED → PROTOTYPE → PILOT → DEPLOYED → IMPACT_EVALUATED
```

Rejection and assignment decline/recall follow separate permitted transitions. The backend checks roles, ownership and required evidence, and records events and notifications for lifecycle changes.

## Project structure

The [project guide](project-guide.md) follows one citizen report through all five roles and explains each application file, directory, migration and test.

| Directory | Purpose | Stack |
| --- | --- | --- |
| `frontend/` | Browser application for all five roles | React, TypeScript, Vite, Leaflet, Recharts |
| `core-platform/` | REST API, authentication and business workflow | Java 21, Spring Boot 3, Maven, Spring Data JPA, Flyway |
| `ai-service/` | Stateless classification, embeddings, transcription and proposal service | Python 3.11+, FastAPI |
| `scripts/` | Acceptance tests and operational rehearsals | Python and shell |

The frontend calls the Spring API using bearer tokens. Spring calls the FastAPI service through `AiClient` with short timeouts. Failed or low-confidence enrichment routes reports to manual review while preserving submission.

New reports allow a title of up to 255 characters and a description of up to 10,000 characters, with a combined limit of 10,000 for the saved title, one space and saved description. The same limits apply to AI classification and proposal inputs; university names allow up to 255 characters. Oversized new reports return HTTP 400. Previously stored longer descriptions remain readable; proposal drafting returns a labelled template fallback for them without shortening the saved report.

Development uses an in-memory H2 database. PostgreSQL is available through the production profile and optional Docker Compose database service.

## Prerequisites

- JDK 21 and Maven 3.9+.
- Python 3.11+ with `venv` and `pip`.
- Node.js 22.22.2+ on the 22.x line, or 24.15.0+ on the 24.x line, with npm, to satisfy the frontend tooling requirements.
- Docker with Compose, only if using the optional PostgreSQL setup.

Commands below use a POSIX shell and start from the repository root unless stated otherwise.

Set `JAVA_HOME` to your JDK 21 installation. On macOS:

```sh
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
```

Maven selects Java 21 for compilation and tests through toolchain discovery. For an installation it cannot discover, set `JAVA21_HOME` or register the JDK in `~/.m2/toolchains.xml`. Keep `JAVA_HOME` set to Java 21 when using `spring-boot:run`.

## Run locally

### 1. Prepare dependencies

Create the Python environment and install service and test dependencies:

```sh
python3 -m venv ai-service/.venv
ai-service/.venv/bin/python -m pip install -c ai-service/constraints.txt -e './ai-service[test]'
```

Install the locked frontend dependencies:

```sh
cd frontend
npm ci
```

### 2. Start the supporting service

In a terminal at the repository root:

```sh
cd ai-service
AI_MODE=mock .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Mock mode requires no provider credentials. It uses deterministic classification, hash-based embeddings, a transcription stub and proposal templates. Real mode supports explicitly configured local English classification, embeddings, transcription and constrained draft proposals. Unavailable or low-confidence results preserve the existing manual fallbacks. [Setup and evaluation](../ai-service/README.md#additional-local-evaluations)

### 3. Start the backend and frontend with email and phone sign-in

From the repository root, run the [combined local launcher](#local-email-launcher) with Python 3.11 available.

```sh
SIH_EMAIL_FRONTEND_PORT=5173 SIH_EMAIL_BACKEND_PORT=8080 ./scripts/dev-email.sh
```

Open [Login](http://localhost:5173/login). Choose **Create a citizen account** and open the activation link in the launcher's private `mail.log`. Set a password, then sign in with the email, password and latest emailed code. **Forgot password** sends a single-use link to the same log. The link expires after 30 minutes. Existing phone accounts can choose **Sign in with phone** and read the OTP in `core.log`.

The launcher uses an in-memory H2 database. Stopping it clears accounts and reports created in that run.

### Alternative phone-only backend

```sh
umask 077
AI_BASE_URL=http://127.0.0.1:8000 SPRING_PROFILES_ACTIVE=dev EMAIL_AUTH_ENABLED=false \
  mvn -f core-platform/pom.xml spring-boot:run 2>&1 | tee /tmp/sih-core.log
```

The default `dev` profile applies Flyway migrations and seeds sample data: 10 universities, 30 faculty profiles, 20 reports, 8 projects, 5 industry organizations, a government organization and one user per role. Reports use Jharkhand districts and approximate coordinates; organization and faculty identities are fictional.

**H2 data is lost when the backend stops.** Uploaded files are stored separately under `UPLOAD_DIR`, which defaults to `./uploads` relative to the backend working directory. The local log contains development OTPs; keep it private.

### Phone-only frontend

In a third terminal at the repository root:

```sh
cd frontend
VITE_EMAIL_AUTH_ENABLED=false npm run dev -- --host localhost --port 5173 --strictPort
```

Open [http://localhost:5173](http://localhost:5173). The frontend defaults to the API at `http://localhost:8080`.

To change the API address, copy `frontend/.env.example` to `frontend/.env.local`, set `VITE_API_URL` to the backend origin **without `/api`**, and restart Vite. If the frontend origin changes, also update the backend's `CORS_ALLOWED_ORIGINS`.

### Local service URLs

| Service | URL |
| --- | --- |
| Frontend | [http://localhost:5173](http://localhost:5173) |
| Backend health | [http://localhost:8080/actuator/health](http://localhost:8080/actuator/health) |
| Swagger UI | [http://localhost:8080/swagger-ui/index.html](http://localhost:8080/swagger-ui/index.html) |
| OpenAPI specification | [http://localhost:8080/v3/api-docs](http://localhost:8080/v3/api-docs) |
| FastAPI health | [http://localhost:8000/health](http://localhost:8000/health) |
| FastAPI documentation | [http://localhost:8000/docs](http://localhost:8000/docs) |

## Development login

Open the frontend login page, enter a seeded phone number and request an OTP. Read the latest six-digit code from the backend terminal or `/tmp/sih-core.log`, then enter it in the browser. There are no passwords or fixed OTPs.

| Role | Phone | Organization |
| --- | --- | --- |
| CITIZEN | `9000000000` | — |
| ADMIN | `9000000001` | — |
| UNIVERSITY | `9000000002` | University 1 |
| INDUSTRY | `9000000003` | Industry 1 |
| GOVERNMENT | `9000000004` | Government |

New citizens can register by phone in this mode. Administrators can provision university, industry and government accounts by selecting a matching organization. With email mode enabled, admins can approve university and industry applications or register partners directly using their work email.

OTPs expire after five minutes, are single-use and allow five incorrect attempts by default. Production instances sharing a PostgreSQL database and `JWT_SECRET` share the attempt counter, expiry and resend cooldown. Flyway V5 stores at most one OTP record per account. Its keyed digest uses an OTP-specific key derived from the signing secret. Changing the secret invalidates outstanding codes and tokens. After the cooldown, issuing a new code replaces the old one. A failed send invalidates the pending code, and failed delivery during registration rolls back the new account. JWTs expire after one hour by default; the frontend stores them in `sessionStorage`. Restarting the backend with its ephemeral development signing key invalidates existing tokens.

For API clients, request an OTP with `POST /api/auth/otp/request`, verify it with `POST /api/auth/otp/verify`, and send the returned `accessToken` as `Authorization: Bearer <accessToken>`. Swagger UI's **Authorize** control accepts the access token.

An active report submitter or active ADMIN can read its uploaded photo with `GET /api/challenges/{id}/photo` and a bearer token. The response contains the original image bytes, a detected `image/png`, `image/jpeg`, `image/webp` or `image/gif` content type, and `Cache-Control: no-store`. Other roles and other citizens cannot read it. Missing or invalid files return 404. The API never returns the private upload path.

The public explorer lists validated reports by district. Exact coordinates are available to the submitting citizen, active admins and the assigned university in the report detail. `GET /api/challenges/{id}/audio` returns private recordings to the submitting citizen and active admins with a bearer token. Visitors can play recordings after the reporter opts in and the report is public. Audio responses use `Cache-Control: no-store`, and public access ends when consent is withdrawn or moderation hides the recording or report. Reviewed transcripts have their own publication control. [Publication workflow](../frontend/README.md#citizen-publication-and-moderation)

### Local walkthrough

1. As Citizen, submit two Gumla water reports with identical titles and descriptions. Use latitude and longitude `23.044, 84.542` for the first and `23.045, 84.542` for the second.
2. As Admin, find the newer report in **Moderation** and choose **View duplicate candidates** on its report card. Choose **Compare** on the first report, check the combined count and choose **Merge reports**. Validate and categorize the original, then assign it to **University 1** in Allocation.
3. As University, accept the assignment, review the proposal draft and create the project. Add a completed milestone with a prototype outcome.
4. As Industry, pledge support on the project and record a delivery. As University, acknowledge receipt and record the prototype.
5. As Government, approve the pilot, confirm deployment and record an impact assessment. The original citizen can then confirm the fix or report that the issue persists.

## Configuration

Set environment variables in the terminal that starts the relevant service. The backend does not automatically load a root `.env` file.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SERVER_PORT` | `8080` | Backend port |
| `SPRING_PROFILES_ACTIVE` | `dev` | `dev` for H2 and seeds; `prod` for PostgreSQL |
| `AI_BASE_URL` | `http://localhost:8000` | FastAPI service address used by Spring |
| `AI_TIMEOUT` | `2s` | Per-call timeout without retries |
| `AI_RANKING_EMBEDDING_BUDGET` | `2s` | Stop starting uncached faculty embedding calls after this ranking budget |
| `AI_CONFIDENCE_THRESHOLD` | `0.70` | Threshold for automatic enrichment acceptance |
| `AI_MODE` | `mock` | FastAPI mode: `mock` or `real` |
| `VITE_API_URL` | `http://localhost:8080` | Frontend API origin, configured through Vite |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:3000` in dev; empty in prod | Comma-separated frontend origins |
| `UPLOAD_DIR` | `./uploads` in dev; required in prod | Absolute path to a private, persistent directory in prod |
| `JWT_SECRET` | Ephemeral in dev; required in prod | Signing secret, at least 32 UTF-8 bytes |
| `JWT_TTL` | `PT1H` | Token lifetime |
| `OTP_TTL` | `PT5M` | OTP lifetime |
| `OTP_RESEND_DELAY` | `PT30S` in prod; `PT0S` in dev | Per-account wait between sends, including after a successful login. Early requests return HTTP 429. Production requires a positive duration. |
| `OTP_MAX_ATTEMPTS` | `5` | Incorrect OTP attempt limit |
| `UNIVERSITY_RESPONSE_DEADLINE` | `P7D` | Assignment response window |
| `DUPLICATE_SIMILARITY_THRESHOLD` | `0.85` | Minimum cosine similarity or word overlap for duplicate candidates |
| `DUPLICATE_RADIUS_KM` | `10` | Maximum distance for duplicate candidates |

## Use PostgreSQL

Start Docker, then run from the repository root:

```sh
export DB_PASSWORD='replace-with-a-local-password'
docker compose --profile database up -d --wait postgres
```

The database is exposed at `localhost:5433`. Stop the H2 backend, then start it in a terminal with Java 21 and the same `DB_PASSWORD`:

```sh
# For a local PostgreSQL run on a single machine. Use a persistent mount in a container.
export UPLOAD_DIR="$HOME/.local/share/sih-platform/uploads"
(umask 077 && mkdir -p "$UPLOAD_DIR")
export SPRING_PROFILES_ACTIVE=prod
export DB_URL='jdbc:postgresql://localhost:5433/sih'
export DB_USERNAME=sih
export JWT_SECRET='replace-with-a-random-secret-of-at-least-32-bytes'
export CORS_ALLOWED_ORIGINS='http://localhost:5173'
mvn -f core-platform/pom.xml spring-boot:run
```

Flyway applies the schema and Hibernate validates it. A new production database has no seeded accounts or organizations. Production phone OTP sends return HTTP 503 pending an institution-owned delivery gateway. Use the dev profile for the seeded login walkthrough.

PostgreSQL data persists in a named Docker volume. To stop the database while retaining data:

```sh
docker compose --profile database down
```

Run all production instances as the same service user and mount the same persistent POSIX directory at the same absolute `UPLOAD_DIR`. The directory must exist, be writable, and have mode `0700` before startup. For an upgrade, mount the existing attachments at their recorded absolute paths. Back up the files with the database. The service stores new files privately, ignores client filenames, checks declared media types and file signatures, enforces the per-file limit (1 MiB by default), and removes new files if submission rolls back. Signature checks do not fully decode media. To return to H2, stop the backend and use the explicit `SPRING_PROFILES_ACTIVE=dev` startup command above.

### Bootstrap production accounts and organizations

On the operator host, use Java 21, the packaged backend JAR and the production database settings (`DB_URL`, `DB_USERNAME`, `DB_PASSWORD`). Confirm the target database before running the command. It applies Flyway migrations, runs a single database operation and exits. The HTTP server and development seeding are absent from this command. Keep operator input files private and retain the returned account and organization UUIDs in the institution's restricted records.

```sh
onboard() {
  java -Dloader.main=in.sih.operator.ProductionOnboarding \
    -cp core-platform/target/core-platform-0.0.1-SNAPSHOT.jar \
    org.springframework.boot.loader.launch.PropertiesLauncher "$1"
}

onboard bootstrap-admin < /secure/path/first-admin.json
onboard add-organization < /secure/path/university.json
onboard add-organization < /secure/path/industry.json
onboard add-organization < /secure/path/government.json
```

- `bootstrap-admin` takes `name` and `phone`. Use the exact approved phone string for subsequent sign-in. Repeating it for an existing active administrator returns the same account ID. A different phone requires there to be zero active administrators. A phone already registered to an inactive account or another role is refused.
- `add-organization` takes `type` (`UNIVERSITY`, `INDUSTRY`, or `GOVERNMENT`), `name`, `description`, `address`, `latitude`, and `longitude`. The exact type and trimmed, case-sensitive name identify the organization on repeat runs. A repeat returns its existing ID and preserves its metadata and memberships. If a concurrent operation reports a conflict, repeat the same command and input.
- Once delivery is available, the administrator uses `/admin/accounts` to provision the approved partner accounts under their organizations. An active administrator can add another administrator through `POST /api/users` with `role` set to `ADMIN` and no `organizationId`.

To remove access, save the departing account's UUID in a private JSON file as `{"id":"<account UUID>"}` and run `onboard deactivate < /secure/path/departing-account.json`. The command can be repeated. The account and its history are retained. OTP requests and verifications for that account fail, and issued JWTs receive HTTP 401 on the next authenticated request. A request already authenticated may finish.

For admin recovery, have a reachable administrator provision the approved replacement through the API, confirm the replacement can sign in, then deactivate the former account. If no administrator can sign in, the operator deactivates every unrecoverable active administrator and runs `bootstrap-admin` with the replacement's approved, unused phone. Verify the replacement can sign in and the former token returns HTTP 401. Account recovery requires a working OTP gateway.

### Email sign-in and partner approval

Set `EMAIL_AUTH_ENABLED=true` for Spring and `VITE_EMAIL_AUTH_ENABLED=true` when building the frontend. Citizens can register by email. University and Industry applicants get a private status reference, and an admin verifies affiliation and selects the matching organization. An approved applicant can request a fresh activation link after a delivery failure. Citizens and approved partners set a password and then sign in with it and an emailed code. Resetting a password invalidates prior sessions and pending codes.

#### Local email launcher

After installing the frontend dependencies and selecting Java 21, run this from the repository root with Python 3.11 installed:

```sh
./scripts/dev-email.sh
```

Open [Email login](http://localhost:5174/login) and choose **Sign in with email**, **Sign in with phone**, or **Apply for university or industry access**. The launcher enables both flags and starts Vite, Spring with a fresh in-memory H2 database, and a loopback SMTP capture for synthetic addresses. It prints a private directory containing `mail.log` for activation links and sign-in codes and `core.log` for existing phone-account OTPs. The default ports are 5174, 8086 and 8026, so the phone-only stack can keep running on 5173 and 8080. Ctrl+C stops the email stack and clears its in-memory database.

Use `SIH_EMAIL_FRONTEND_PORT`, `SIH_EMAIL_BACKEND_PORT` and `SIH_EMAIL_SMTP_PORT` if those ports are occupied. Outside the launcher, both email flags default to disabled.

| Setting | Purpose |
| --- | --- |
| `EMAIL_PUBLIC_ORIGIN` | Exact frontend origin for activation and reset links. Production email sign-in requires HTTPS. |
| `EMAIL_FROM`, `EMAIL_REPLY_TO` | Approved sender and optional support reply address. |
| `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT` | Approved SMTP service and port, default `587`. |
| `EMAIL_SMTP_USERNAME`, `EMAIL_SMTP_PASSWORD` | SMTP credentials from the institution's secret store. |
| `EMAIL_SMTP_AUTH`, `EMAIL_SMTP_STARTTLS` | Both default to `true`. The production profile requires STARTTLS. |
| `EMAIL_DAILY_QUOTA` | Maximum delivery attempts shared across instances in a 24-hour window, default `100`. Set this to the approved quota. |

SMTP connect, read and write timeouts are 3 seconds each. Monitor `platform.email.delivery.success` and `platform.email.delivery.failures` by operation. Request limits use the client address seen by Spring. Verify that address through the institution's trusted proxy configuration before staging. Managed sign-in for Admin and Government and real SMTP delivery acceptance are pending.

To migrate an existing account, the citizen or partner links their email after a fresh phone sign-in. If the phone channel is unavailable, an operator verifies identity using the institution's recovery procedure and runs `onboard link-email < /secure/path/email-enrollment.json` with `{"id":"<existing account UUID>","email":"<verified address>"}`. The command uses the same production email settings and signing secret as the application. Completing enrollment retains the original user UUID and relationships, invalidates old sessions and disables phone sign-in for that account. Before enrolling real accounts, rehearse rollback with a release that enforces the migrated account's access rules.

## Tests and builds

Run these commands from the repository root:

```sh
# Backend tests and executable JAR
mvn -f core-platform/pom.xml clean verify

# FastAPI tests
(cd ai-service && .venv/bin/python -m pytest -q)

# Frontend lint, type checks, production build and unit tests
(cd frontend && npm run lint && npm run build && npm test)
```

The backend JAR is written to `core-platform/target/core-platform-0.0.1-SNAPSHOT.jar`. Frontend build output is written to `frontend/dist/`; static hosting must serve `index.html` for browser routes.

### PostgreSQL workflow verification

With Docker running, execute `./scripts/postgres-workflow.sh` from the repository root. The runner starts a disposable PostgreSQL 16 container on a random loopback port, runs the workflow tests, and removes the container and its data on exit. Run the regular Maven verification above for the H2 suite.

The tests load the production Spring profile with test-only users, simulated authenticated requests and a stub AI client. They exercise the controllers from submission through impact evaluation, including simultaneous merges and first pledges, rollback after a pledge write, and event and notification checks after restarting the Spring application context.

Run `./scripts/postgres-workflow.sh durability` to start two local application instances on disposable PostgreSQL, race OTP requests and verification, split failed attempts between instances, then reopen the application and check the pending OTP and attachment bytes. This test captures codes in memory and sends no SMS.

Run `./scripts/postgres-workflow.sh onboarding` to test repeatable bootstrap, real JWTs through the production-profile security filters, partner provisioning, replacement admin access, deactivation and citizen return to a saved report. OTP delivery is captured in memory.

Run `./scripts/postgres-workflow.sh clarification` to verify the V5-to-V6 upgrade, competing private questions/replies, races with moderation/merge, transactional rollback and retained private history after reopening the application context.

Run `./scripts/postgres-workflow.sh publication` to verify the V11-to-V12 upgrade, private legacy audio, publication and moderation racing on the same report, and retained access controls after reopening the application context.

Run `./scripts/postgres-workflow.sh followup` to verify the V8-to-V9 upgrade, citizen issue-report retries, competing government reviews, confirmation/impact races, notification rollback and retained private follow-up history after reopening the application context.

Run `./scripts/postgres-workflow.sh fulfillment` to verify the V11 ordinary-pledge retry key alongside installment accounting, the legacy upgrade, concurrent requests and replay after a fresh application context. An ordinary `POST /api/projects/{id}/pledges` requires a UUID `submissionKey`; first creation returns 201, an identical retry returns 200, and a changed request with that key returns 409. Keys are scoped to the project and industry organization. Sponsor-pilot confirmation retains its separate action.

### Operational monitoring and recovery

Unexpected API 500 responses include `X-Request-Id` and a matching JSON `requestId`. Search the server log for that ID to find the HTTP method, route pattern, exception class and source location. Diagnostics omit request data and raw exception messages. Expected validation, authorization and conflict errors keep their existing responses without an unexpected-error log.

An ADMIN bearer token can read `GET /actuator/metrics` and `GET /actuator/metrics/{name}`. Each timer exposes COUNT, TOTAL_TIME and MAX for this application instance since startup. Filter with `?tag=operation:intake`, for example, on `platform.ai.fallback`.

| Timer | What it measures |
| --- | --- |
| `platform.ai.calls` | Outbound HTTP attempts and elapsed time, grouped by classify, embed, transcribe or draft-proposal, including failed attempts |
| `platform.ai.fallback` | Time to reach manual intake review, manual transcription, template draft or faculty rule scoring. Faculty counts one decision per profile |
| `platform.assignments.overdue` | Newly flagged assignments after transaction commit and elapsed time from processing that assignment through commit |
| `platform.otp.delivery.failures` | Failed sends and time spent attempting delivery |

Operation tags are fixed names. Metrics contain no submitted content, phone numbers, codes or tokens. In-app notifications commit with the workflow. Production phone OTP delivery is unavailable. Account email delivery requires an approved SMTP configuration.

`GET /actuator/metrics/platform.moderation.oldest.pending` reports the elapsed seconds since the oldest report in the admin Moderation queue was submitted. An empty queue reports zero. The unfiltered Moderation tab and gauge share the same criteria. Submitted and validated reports are pending, as are categorized reports with an unresolved moderation or duplicate flag. Merged, rejected and assigned reports leave this queue. The queue size is available as `totalElements` on `GET /api/admin/challenges?queue=moderation&size=1`. Track the publication, allocation and overdue queues in their respective tabs.

Run `./scripts/postgres-workflow.sh recovery` with Docker running. The drill quiesces its disposable fixture before pairing a PostgreSQL custom-format dump with an archive of the private uploads. It restores into a fresh database and an empty volume location at the same absolute path, compares project, challenge, event and notification rows, then checks both attachment paths, bytes and private permissions. For a deployment backup, pause writers across all instances until both snapshots are complete. Restore the matching pair at the recorded mount path before resuming intake.

### Release, recovery and rollback on the target host

Before the rehearsal, record the host, public hostname, deployment and backup owners, secret store, private upload mount, off-host backup destination, maximum data loss (RPO) and maximum recovery time (RTO). Use a rehearsal database, upload volume and credentials dedicated to this exercise. Agree how the operator will pause intake and stop every writer, including scheduled jobs and account operators.

1. **Build the release.** Record the source commit with `git rev-parse HEAD` and run the tests and builds above. Build the frontend with `VITE_API_URL` set to the final HTTPS origin without `/api`. Record the executable JAR and frontend bundle hashes, Java, Node, Python and PostgreSQL versions, the latest applied Flyway migration, and hashes for any enabled models. Scan the resolved Maven runtime dependencies, npm lockfile and installed Python packages against current advisories. Keep the scan findings and release decision with the release record. Retain the previous artifacts and their configuration alongside the candidate.
2. **Configure and start.** Use the host service manager to start PostgreSQL and the private upload mount before the Java service, restart services after failure, and start them after reboot. Run Java 21 under a service account with `SPRING_PROFILES_ACTIVE=prod`, `SERVER_ADDRESS=127.0.0.1` for a same-host proxy, and production settings from the restricted environment file or secret store. Only the service account needs access to the upload directory, mounted at the recorded absolute `UPLOAD_DIR` with mode `0700`. Bind the same-host FastAPI service to loopback. Keep PostgreSQL and model sockets reachable only by their consumers. Set disk limits or quotas and use local Spring `/actuator/health` and FastAPI `/health` probes. AI failure should trigger an alert while the API continues accepting reports for manual review.
3. **Configure the HTTPS proxy.** Serve the frontend bundle and fall back to `index.html` for browser routes. Route `/api` and `/api/` requests and descendants unchanged to Spring. Keep management routes private and prevent static fallback for API and management paths. Use the exact approved HTTPS origin in `CORS_ALLOWED_ORIGINS`. Use a bounded request size at the proxy (3 MiB accommodates two 1 MiB files and the report fields) and retain Spring's 1 MiB per-file limit. Keep credentials and private request data out of proxy logs and disable proxy caching for API responses. Check HTTPS, certificate renewal, a direct browser deep link and authenticated upload from another device. Verify an oversized body is rejected at the proxy and an oversized file below the proxy limit is rejected by Spring. Verify an anonymous request cannot read metrics, a new production database has no demo accounts, and no OTP appears in logs. In the rehearsal, stop FastAPI and confirm an authenticated report submission persists in the admin manual-review queue. Production sign-in acceptance requires an institution-owned OTP gateway.
4. **Take a paired backup.** Pause intake, let in-flight requests finish and stop every database and upload writer. In a private staging directory for one unique backup pair, run the following as an operator authorized to read both data stores. Export `PGSERVICE` with the libpq service name for the rehearsal source database and `UPLOAD_DIR` with its mounted absolute directory.

   ```sh
   (
     set -eu
     umask 077
     pg_dump --dbname="service=$PGSERVICE" --format=custom --file=db.dump
     tar -C "$UPLOAD_DIR" -cpf uploads.tar .
     shasum -a 256 db.dump uploads.tar > SHA256SUMS
   )
   ```

   Record the pair ID, database identity, `UPLOAD_DIR`, release ID, snapshot cutoff in UTC and completed checksum. Resume writers once both snapshot files are complete. Schedule the same coordinated job through the host scheduler and publish the checked pair to the protected, independent backup destination. Treat it as recoverable once both files and the manifest are verified there. Keep the backup encrypted, restrict reads and configure a late or failed backup alert to the accountable operator.
5. **Restore and verify.** Download one matching pair, run `shasum -a 256 -c SHA256SUMS`, and confirm that `PGSERVICE` now points to a fresh isolated restore database. Mount an empty private volume at the recorded `UPLOAD_DIR` on the isolated restore host or namespace. Restore the archive under the service user and the database under its intended owner.

   ```sh
   pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="service=$PGSERVICE" db.dump
   tar -C "$UPLOAD_DIR" -xpf uploads.tar
   ```

   Start the recorded release against the restored pair. Compare a report, its ordered event history, a project, a notification and the original attachment hashes. Confirm the submitter can read their private bytes and an unrelated account and an anonymous visitor are denied. Restart and repeat the reads. Record the snapshot cutoff, simulated failure time and time service verification finished, then compare data loss and elapsed recovery time with the agreed RPO and RTO.
6. **Rehearse a failed release.** Pause intake and stop writers at the failed release. Take a fresh pair before changing anything so writes made after the earlier recovery point can be reconciled. Use the previous application with the current database only after rehearsing that pair of versions on a copy and confirming schema validation, access controls and the write path. If incompatible, rehearse the forward fix or restore the earlier pair in isolation and reconcile intervening writes before switching traffic. Keep the failed database and files available to the operator until reconciliation is verified. Have a second operator follow this runbook from the release record, restart the stack and return service. Record the observed rollback boundary, elapsed time and evidence in the institution's release record.

### Peak traffic and moderation rehearsal

Record the release, expected peak submissions per minute, concurrent users, usual upload sizes, nearby report and faculty counts, and the agreed p95, unexpected error, queue age and catch-up thresholds before running the exercise. Use isolated staging with synthetic accounts, reports and media. Gather Hikari active, pending and maximum connection counts, service RSS and storage usage during each phase. Compare successful submissions with a database count for the unique synthetic title and check citizen readback.

Use the test extra in the pinned AI Python environment to run the intake client. Create a mode-0600 fixture JSON file with `citizen_tokens` (an array), `admin_token`, `reference_id` (an existing categorized report with nearby comparable embeddings), and `report` (a valid challenge request with a unique synthetic title in the dense district). Use short-lived sessions for controlled staging accounts. Keep the fixture outside the source tree and remove it after the rehearsal using the host's normal secret handling process.

```sh
ai-service/.venv/bin/python scripts/rehearse-intake.py \
  --url https://staging.example.invalid --fixture /private/rehearsal/fixture.json \
  --photo /private/rehearsal/fixture.png --audio /private/rehearsal/fixture.wav \
  --bursts 2 --concurrency 12 --intake-p95 5
```

Measure cold and warm versions of the selected models. Repeat with AI slower than the configured Java timeout and with AI stopped. In both outage cases add `--expect-manual` and use a fresh synthetic title for each run. The client measures intake, public exploration, duplicate lookup and university ranking and reads back the acknowledged reports and both attachments as their owners. Walk through registration, sign-in and multipart submission on a controlled phone using the staging gateway before final acceptance. Capture client aggregates, pool and host samples, and fallback timer counts.

For each shift, name a primary moderator and backup. Have the primary request clarification on an outage report. Have its citizen reply and the backup pick up the private history, review duplicate candidates, validate and categorize the report, and assign it. At handover, record queue counts, age, any reports waiting on a reply and who owns the next action in the institution's restricted operations channel. Time the return to the agreed queue baseline from the last outage acknowledgement and confirm every acknowledged report can still be retrieved.

Configure the institution's existing monitor with these checks and send test alerts to the on-duty operator and backup. Record delivery and acknowledgement without copying private content into alerts.

| Signal | Measurement and test |
| --- | --- |
| Oldest pending review | Poll the admin-only queue metric with approved operator access. Compare with the agreed age limit. Verify an overdue synthetic item alerts and that clearing it resets the signal. Treat an unavailable metric as a monitoring failure. |
| Failed or late paired backup | Alert immediately if the host scheduler reports a failed backup job. Independently alert if the latest verified pair's snapshot cutoff at the protected destination exceeds the agreed backup interval and grace period. Advance the recorded cutoff only after both files and the manifest verify at that destination. Rehearse a failed dump against the disposable destination and confirm the cutoff stays at the previous verified pair. |
| Low disk space | The production Spring health probe checks the upload filesystem. Set `MANAGEMENT_HEALTH_DISKSPACE_THRESHOLD` to the approved headroom (for example, `2GB` on a suitably sized volume) and alert when the local health endpoint returns 503. Use the host's filesystem monitor to check available bytes on separate PostgreSQL and backup volumes. Verify the upload alert in rehearsal by temporarily setting the threshold above available space and then restoring it. |

Record measured values, staff acknowledgement and the resulting intake cap in the institution's release record.

### Matching and dashboard measurements

Duplicate checks use cosine similarity for compatible real embeddings. When either report has no embedding or uses the mock hash, the check compares words in the title and description after Unicode normalization, lowercasing and punctuation removal. Identical nonempty word sequences score 1. Otherwise, at least four distinct words must match and the score is twice the number of shared distinct words divided by the sum of both distinct word counts. Both methods use the configured threshold and radius inclusively. Ranking deducts up to 0.1 from similarity in proportion to distance within the radius. Admins see the original similarity and distance separately. A score measures similarity and does not establish that two reports describe the same incident.

Run `mvn -f core-platform/pom.xml -Dtest=MatchingPerformanceTest,AnalyticsServiceTest test` for H2 or `./scripts/postgres-workflow.sh matching` for disposable PostgreSQL 16. Both use the dev fixture (20 challenges, 8 projects, 10 universities, 30 faculty), including a matching report pair, one overdue assignment and a deterministic in-process embedding stub. Each measured operation starts with a cleared JPA persistence context. The repeat ranking keeps the faculty vector cache.

| Operation | SQL statements before → after | Entities loaded before → after | Embedding calls before → after | H2 ms before → after | PostgreSQL ms before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Discover two projects with milestones | 11 → 2 | 18 → 6 | 0 → 0 | 7.6 → 2.9 | 11.9 → 4.5 |
| Government dashboard | 27 → 3 | 112 → 0 | 0 → 0 | 19.6 → 10.3 | 29.8 → 11.4 |
| Find nearby duplicates | 1 → 1 | 20 → 1 | 0 → 0 | 4.0 → 4.3 | 5.1 → 5.5 |
| Rank universities, cold cache | 34 → 4 | 66 → 40 | 30 → 12 | 18.3 → 11.5 | 29.6 → 15.6 |
| Repeat ranking | 34 → 4 | 66 → 40 | 30 → 0 | 9.7 → 4.2 | 18.7 → 7.4 |
| Flag one overdue assignment and notify | 9 → 9 | 22 → 3 | 0 → 0 | 8.0 → 5.5 | 11.2 → 9.2 |
| Check again with nothing overdue | 1 → 1 | 20 → 0 | 0 → 0 | 1.1 → 0.5 | 1.7 → 1.0 |

Counts matched on both databases. Milliseconds are single local observations and include query execution, mapping and flush. The automated checks use result and work counts rather than timing thresholds. These duplicate measurements predate local word matching. Lookup now selects earlier, unmerged, non-rejected reports in a latitude band and checks the exact Haversine distance before comparing text. The dashboard aggregates over report, pledge and lifecycle history, so its database cost grows with the dataset even though its query count stays fixed.

Ranking caches up to 512 successful, compatible faculty embeddings per application instance. The key includes the exact faculty input, the challenge embedding model and its dimensions. Identical faculty inputs share a vector. Edits and incompatible model versions miss the cache. On an AI failure, cached matches remain usable and uncached faculty receive rule scores. A restart clears the cache.

Proposal drafting fetches only the acting university's faculty and expertise. On the 10-university, 30-faculty dev fixture, a draft loaded 3 faculty with 4 SQL statements and 1 AI call. Ranking starts no new uncached embedding call after its 2-second budget; cached vectors still count and other faculty receive rule scores. An in-flight call can take up to `AI_TIMEOUT` (2 seconds by default), so embedding work can take approximately 4 seconds before database and scoring time. A slow-call fixture used 4 SQL statements, loaded 40 entities and made 1 embedding call; cold and repeated normal rankings made 12 and 0 calls respectively. These are local observations, not production latency guarantees.

### Live HTTP scenario

With dev backend and mock FastAPI running, use the backend log from the startup command:

```sh
python3 scripts/e2e.py --core-log /tmp/sih-core.log --ai up
```

The scenario logs in as all five roles and exercises submission, duplicate merge, allocation, proposals, teams, pledges, milestones, deployment, impact evaluation and citizen feedback. It adds records and compares analytics deltas; avoid concurrent writes during the run.

To verify outage fallback, stop only FastAPI and leave the backend running:

```sh
python3 scripts/e2e.py --core-log /tmp/sih-core.log --ai down
```

Restart FastAPI afterward. Use `--core-url` and `--ai-url` if service addresses differ from the defaults.

### Browser tests

With dev backend, mock FastAPI and Vite running, and Playwright Chromium installed:

```sh
cd frontend
SIH_CORE_LOG=/tmp/sih-core.log npm run e2e
```

For the separate fallback test, stop only FastAPI and run from `frontend/`:

```sh
E2E_AI_DOWN=1 SIH_CORE_LOG=/tmp/sih-core.log npm run e2e:fallback
```

Restart FastAPI afterward. Tests use the seeded accounts and fresh OTPs from the log; they do not start services. `E2E_BASE_URL` overrides `http://localhost:5173`. See [browser test details](../frontend/README.md#live-browser-tests) for prerequisites and retained failure artifacts.

## Current limitations

- The frontend provides a shared responsive layout; browser accessibility and device testing remain part of deployment acceptance.
- Real AI capabilities are opt-in and evaluated on synthetic English examples. Production delivery and managed Admin and Government sign-in remain pending. Development defaults to mock AI and console OTP.
- Pledges record support commitments; they do not process payments.
- Administrators can look up organizations by type, and government users can browse projects and district incident counts. Account listing remains deferred.
- Ranking returns all universities and faculty. Densely clustered reports can still yield many duplicate candidates. Production-scale latency has not been measured.

See [frontend documentation](../frontend/README.md) for role-specific flows and API constraints.
