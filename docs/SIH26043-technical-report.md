# SIH26043 technical report

## Societal Innovation Platform

**Repository assessment and deployment guide**\
Source revision `4415893` · 16 December 2026

SIH26043 takes a citizen's report of a local problem through administrative validation, university allocation, project planning, industry support, government deployment and impact evaluation. It records both the current state and the history of decisions. Public discovery, private clarification and publication controls give citizens separate ways to participate after submitting a report.

The system consists of a React web application, a Spring Boot platform API and a Python FastAPI inference service. The Spring application is the system of record. Its default development profile uses in-memory H2. Its existing production profile uses PostgreSQL with Flyway migrations. Attachments are stored on a private filesystem and must be made durable alongside the database.

This report covers how the services fit together, what each major tool does, how the workflows are enforced, the database and file-storage boundary, the tests and reproducibility evidence, and a repository-wide file reference. The deployment guide includes a clean start, a separate migration path for data worth keeping, and a recovery drill.

Evidence comes from the tracked source tree, configuration, migration history, tests, fixture metadata, fresh local commands and primary PostgreSQL, pgJDBC and Flyway documentation. The report treats local test results, historical README measurements and target-host acceptance as distinct evidence.

**Recommended reading order**

- **How the product works** — Sections 1–4 explain roles, service boundaries, API design and the lifecycle.
- **How the code works** — Sections 5–17 trace intake, matching, collaboration, identity, the frontend, AI and the schema.
- **How to run and ship it** — Sections 18–27 cover local use, tests, permanent storage, recovery, deployment and release priorities.
- **Where to find everything** — The appendices contain the HTTP route reference and a per-file directory for all 308 tracked files.

<div class="page-break"></div>

## Contents

| Section | Topic |
| --- | --- |
| 1 | Product and roles |
| 2 | Runtime architecture |
| 3 | Toolchain and dependencies |
| 4 | Challenge lifecycle and transaction boundaries |
| 5 | Citizen intake and validation |
| 6 | Attachments, consent and publication |
| 7 | Matching, duplicates and allocation |
| 8 | University projects, teams and milestones |
| 9 | Sponsor-backed pilot negotiation |
| 10 | Pledges and fulfillment accounting |
| 11 | Government review, analytics and citizen follow-up |
| 12 | Phone authentication and JWT sessions |
| 13 | Email identity and partner onboarding |
| 14 | React routing, data and interaction |
| 15 | FastAPI and the Java AI boundary |
| 16 | Local model adapters and evaluation |
| 17 | Data model and Flyway migrations |
| 18 | Running the project locally |
| 19 | Verification results |
| 20 | Test coverage and reproduction |
| 21 | Permanent database on a local or single host |
| 22 | Managed PostgreSQL and production configuration |
| 23 | Preserving data from an existing installation |
| 24 | Backup, restore and rollback |
| 25 | Web and service deployment |
| 26 | Operations, privacy and performance |
| 27 | Release findings and remaining acceptance |
| A | HTTP route reference |
| B | Tracked-file directory |
| C | Sources and evidence boundaries |

<div class="page-break"></div>

## 1. Product and roles

A **challenge** is a citizen's report of a problem. An **incident** in the analytics view counts the retained report after a duplicate links to another challenge. A **project** is the assigned university's reviewed proposal and execution workspace. A **sponsor pilot** is an optional funding negotiation before normal delivery begins. A **pledge** records a commitment, and fulfillment records deliveries and acknowledgement.

| Actor | Main responsibilities |
| --- | --- |
| Anonymous | Browse the public landing page, explorer, eligible reports and university department profiles. |
| Citizen | Submit a challenge, review media and consent, reply privately to admin, request publication changes, confirm a fix or raise a follow-up. |
| Administrator | Validate, classify, merge, allocate, handle overdue assignments, moderate publication and process partner applications. |
| University | Maintain faculty profiles, accept assignments, prepare proposals, manage project teams and milestones, and acknowledge industry support. |
| Industry | Discover eligible projects, negotiate certain sponsor pilots, pledge support and report deliveries. |
| Government | Review prototype and pilot evidence, approve deployment, record impact and review citizen follow-ups. |
| Deployment operator | Bootstrap the first admin, create approved organizations, deactivate an account and run assisted email enrollment. |

The main loop starts with report creation. Administrators see machine suggestions when available and can resolve review flags. Universities receive an allocation with a deadline. A university's saved proposal creates the project. The first valid industry pledge advances the workflow. Prototype evidence comes from project milestones. Government staff close the loop through pilot, deployment and impact actions. Citizens can respond through private clarification before allocation and report post-deployment outcomes afterward.

One challenge can have multiple historical assignments, lifecycle events, clarification entries and follow-ups. The workflow currently uses one active assigned university and one project per challenge. Organization scope is checked independently of the signed-in role. For example, a university account needs membership in the assigned organization to act on that challenge.

Public data and operations data have different visibility rules. An anonymous report is available only as its published view. Role-aware responses can include additional fields, and the backend checks ownership and organization scope before loading private data. Industry pledges record commitments in the application and the site does not collect or transfer money.

**Start here in the code.** Read `frontend/src/App.tsx`, `ChallengeController.java`, `WorkflowService.java` and `TransitionPolicy.java` for the browser, API entry point and state machine.

<div class="page-break"></div>

## 2. Runtime architecture

```text
Browser
  | HTTPS, React screens and JSON or multipart requests
  v
Web host / reverse proxy
  | serves frontend/dist and forwards /api/*
  v
Spring Boot core-platform
  |---- JDBC via JPA --------------------> PostgreSQL (prod) / H2 (dev)
  |---- private filesystem --------------> attachment photo/audio bytes
  |---- HTTP ----------------------------> FastAPI ai-service
  |                                           | local model runtimes
  |---- SMTP (email flag enabled) --------> institution mail service
  '---- scheduled jobs and metrics -------> same application / database
```

React owns navigation, rendering and transient UI state. It requests typed objects from the API and holds the bearer token in tab session storage. It never needs database credentials. In development, Vite normally serves the frontend at port 5173. It uses the core API at port 8080. Both origins must agree with CORS when served separately.

Spring Boot binds and validates the request, checks security, calls domain services and writes transactional state. Entities map to PostgreSQL or H2 tables through Hibernate; repository queries implement filtered lists, row locks and grouped reads. Flyway reads the SQL files from the packaged JAR and applies schema changes before Hibernate validates the mappings. The core additionally serves legacy static screen shells through Spring MVC. The React build produces a separate artifact.

FastAPI serves capability calls. The core sends task-specific payloads and consumes bounded responses with provider confidence and model metadata where applicable. The core owns moderation, matching policy and publication. This boundary lets the platform accept submissions and route them to humans during inference outages.

PostgreSQL stores the relational system of record. Photos and audio live below the configured upload root; their references are stored as paths in the database. Email is an external side effect. Readiness checks should distinguish a healthy database from model availability, successful SMTP delivery, and the ability to read previously stored attachments. Each has its own failure mode.

Separate release artifacts are the Spring Boot JAR, Vite's `dist/` tree and the Python application plus pinned runtime dependencies. Optional local model weights and executables have separate compatibility and resource requirements. The Compose file in this revision provisions PostgreSQL only. The web proxy, deployment services and production secret store are host responsibilities.

<div class="page-break"></div>

## 3. Toolchain and dependencies

| Tool | What it does here |
| --- | --- |
| Java 21 and Maven | Compile, run JUnit tests and assemble the executable backend JAR. Maven Toolchains selects JDK 21 for module builds and tests. |
| Spring Boot 3.3.5 and embedded Tomcat | Construct the Spring container, run MVC HTTP routes and provide operational endpoints. The POM sets Tomcat 10.1.62. |
| Spring Security, Nimbus JWT and OAuth2 resource server | Authenticate incoming bearer tokens and apply route and method authorization. |
| Hibernate, JPA and Spring Data | Map domain entities to rows and implement repository lookups, projections, locking and transactions. |
| Flyway, H2 and pgJDBC | Apply ordered SQL migrations. H2 powers quick dev feedback. pgJDBC connects the core to PostgreSQL. |
| Actuator, Micrometer and springdoc | Expose health and admin metrics, and generate OpenAPI documentation from Spring controllers. |
| React, TypeScript and React Router | Render screens, type API interfaces and handle client routes and role guards. |
| Vite, npm and ESLint | Install locked JavaScript dependencies, serve development UI, build browser assets and check code. |
| Leaflet and React Leaflet | Display the location picker and map tiles. Manual coordinate entry remains available. |
| Recharts | Draw charts on the government dashboard from API aggregates. |
| Vitest, Testing Library and jsdom | Exercise components, forms, route guards and API adapters in a simulated DOM. |
| Playwright and Chromium | Drive browser journeys and responsive interface checks with either a live or an intercepted API. |
| Python, FastAPI, Pydantic and Uvicorn | Run the AI HTTP service, validate inputs and serialize results. |
| ONNX Runtime, tokenizers, NumPy, faster-whisper, PyAV, llama.cpp | Run selected local models, tokenize, manipulate vectors, decode audio and invoke the relevant inference runtime. |
| pytest and HTTPX | Test Python behavior and the FastAPI contract without needing a deployed API. |
| Docker Compose and PostgreSQL CLI | Start a durable local database and perform maintenance and recovery tests. |

The frontend lockfile describes the exact resolved npm graph. The AI constraints file pins tested Python distributions and includes version markers for some Python 3.11 and 3.12 packages. The root and AI-local READMEs use different example ports for FastAPI. Align the running port with the core's `AI_BASE_URL`. Dependency scanning and model acceptance belong to the release run because they depend on the actual resolved environment.

<div class="page-break"></div>

## 4. Challenge lifecycle and transaction boundaries

| Transition | Actor and required evidence |
| --- | --- |
| `SUBMITTED → VALIDATED` | Admin reviews the citizen report. |
| `SUBMITTED / VALIDATED / CATEGORIZED → REJECTED` | Admin supplies a reason. An active sponsor negotiation must be cleared. |
| `VALIDATED → CATEGORIZED` | Admin confirms a category and clears moderation state. |
| `CATEGORIZED → ASSIGNED` | Admin selects a valid university; sponsor approval applies when relevant. |
| `ASSIGNED → CATEGORIZED` | Admin recalls or the assigned university declines. Assignment fields are cleared. |
| `ASSIGNED → PROPOSAL_CREATED` | Assigned university has accepted and saved its reviewed project proposal. |
| `PROPOSAL_CREATED → INDUSTRY_CONNECTED` | Valid pledge associated with the acting industry user and organization. |
| `INDUSTRY_CONNECTED → PROTOTYPE` | University records a completed milestone with prototype evidence. |
| `PROTOTYPE → PILOT → DEPLOYED` | Government supplies a reason at each step. |
| `DEPLOYED → IMPACT_EVALUATED` | Government supplies a project impact summary. |

`TransitionPolicy` is an explicit state-and-role allowlist. `WorkflowService` then checks domain prerequisites such as a valid university, an existing project, actor scope and required evidence. The generic transition route refuses steps that must happen through assignment, project creation or pledge actions. This binds the status advance to the creation of its supporting record.

Mutations lock the challenge when a shared state decision must serialize. Event creation and in-app notifications are part of the database transaction. If a subsequent write fails, the status, history and notifications can roll back together. Certain multi-row flows such as duplicate merge use deterministic lock ordering. The PostgreSQL integration suites exercise concurrent operations as well as the normal path.

Assignment acceptance is tracked separately from lifecycle status; the challenge can remain `ASSIGNED` while its response becomes `ACCEPTED`. The `NextAction` projection explains the next responsible role, action and any deadline based on the current state. Its strings are guidance for the frontend. The mutation routes still enforce the actual rules.

The citizen's confirmation that a problem is fixed is separate from the government impact evaluation. It is allowed after deployment or impact evaluation, and a repeated confirmation reuses the existing timestamp.

<div class="page-break"></div>

## 5. Citizen intake and validation

The form in `SubmitChallenge.tsx` accepts a title, description, district, coordinates, affected people and optional photo or voice note. `challenge-validation.ts` handles immediate errors and mirrors the broad backend limits. `LocationPicker.tsx` gives the citizen a map, current-location control and coordinate input. The browser can still submit when geolocation is denied or map tiles fail.

`api.ts` sends JSON for a report without media. With a photo or audio it sends multipart data, with a JSON part named `challenge` and the file parts. It leaves the multipart content boundary to the browser. `ChallengeController` has distinct mappings for these content types. It uses Jakarta validation from `ChallengeInput` and delegates owner and report checks to `ChallengeService`.

The backend validates affected people and coordinate bounds. The report title can use up to 255 UTF-16 units. The title, one joining space and description must fit within 10,000 UTF-16 units because the same text is embedded downstream. The frontend and Python service account for the Java and browser representation, including supplementary Unicode characters.

The service reads and validates any attachments. `ChallengeEnrichment` attempts classification and embedding, and `DuplicateService` evaluates whether the report has a nearby compatible candidate. When useful AI fields are missing, low-confidence or invalid, the report can still be accepted with manual moderation. The creation path stores the status and the first event. `NotificationService` records the appropriate notices.

Administrators see submitted and validated reports in moderation as well as categorized reports with unresolved flags. Admins can ask for private clarification. That workflow stores a question and its reply in their own history, creates notices and lets an admin resume reviewing the same report. The `ClarificationService` and repository enforce ownership, role and pending-question rules. Competing requests, merge/transition races and rollback have dedicated test coverage.

The authenticated submitter can find and open the report immediately. Anonymous users see only publicly eligible reports. In particular, a newly submitted report can return 404 for anonymous detail while being available to its owner or admin. A smoke test that needs to verify submitted data should use one of those authenticated views.

<div class="page-break"></div>

## 6. Attachments, consent and publication

`LocalAttachmentStorage` writes to a configured private filesystem. The database stores absolute file paths. Files have generated names, and reads require a regular file directly beneath the configured root. In production the root must exist, be absolute, writable by the service user and have POSIX mode `0700`. Rollback callbacks remove files saved for failed transactions. A filesystem snapshot needs to be paired with the database because a database dump contains attachment references.

The multipart file default is 1 MiB. Spring checks declared media type and common byte signatures. The recognized photo types include PNG, JPEG, WebP and GIF. Voice note formats include WAV, WebM, Ogg, MP3 and MP4 variants. Header recognition establishes the file type at a basic level. Full speech decoding happens in the optional Python speech adapter with its own bounds.

`VoiceNote.tsx` handles browser recording or file selection, duration checks, retry and explicit consent. Pending transcription is editable and transformed into public text only when a citizen approves it. `TranscriptEditor.tsx` sends the previously seen transcript for stale-edit detection. `ChallengeService` accepts a replay of the same reviewed text and rejects conflicting stale edits.

| Asset or action | Scope |
| --- | --- |
| Report details | Anonymous browsing requires an eligible visible challenge. Authorized readers can retain scoped access to private records. |
| Photo | Readable by owner or admin through an authenticated API route. |
| Raw voice | Private by default. The citizen can opt in where eligible and withdraw access. Administrator moderation can hide it. |
| Reviewed transcript | Published independently of raw audio and subject to its own moderation flag. |
| Publication requests | Visible to owner and admin. Admin can resolve a request or apply a documented hide decision. |

Audio and transcript are separate choices. A citizen who wants to share information in text can review the transcript without publishing the recording. A private clarification answer is another separate channel. `PublicationService` puts publication writes and competing moderation decisions behind a challenge lock. It stores the reason, decision, review time and references, and creates in-app notifications. `V12` defaults legacy audio to private. It also introduces per-content moderation flags and a history table.

An attachment with a missing file, a mismatched path after restoration or a file no longer at the original upload mount can fail to load even when the report still exists. Deployment acceptance should read actual authenticated media after a restart and after restoration.

<div class="page-break"></div>

## 7. Matching, duplicates and allocation

`DuplicateService` starts with reports in a latitude band and with a compatible stored embedding model. It validates vectors and calculates Haversine distance and cosine similarity. Defaults include a 10 km radius and an inclusive similarity threshold of 0.85. The candidate list includes report identity, title, score and distance. Vectors are serialized in the relational data and compared in Java, so PostgreSQL can run without a vector extension. Points near a geographic boundary still receive the exact distance check.

A suggestion becomes a merge only through an admin decision. The service locks the candidate and retained report in stable ID order and rechecks eligibility. The duplicate links to the winner and the affected-people count rolls into the retained report according to merge rules. Repeating the same merge observes the existing link. The public and admin views distinguish the original, source report and duplicate implications.

`MatchingService` ranks faculty and universities using the following components.

| Factor | Weight and implementation |
| --- | --- |
| Semantic similarity | 50%. Compatible faculty and report vectors contribute nonnegative cosine. |
| Category expertise | 20%. Category tokens are matched against faculty tags. |
| Distance | 15%. Contribution decreases as Haversine distance grows. |
| Capacity | 10%. Contribution decreases with active workload. |
| Past acceptance | 5%. Uses the observed rate or a 0.5 default for no history. |

A university's highest-scoring faculty member determines its score where it has faculty. Otherwise its proximity, capacity and response history provide the score. Ranking batches repository reads and caches up to 512 successful compatible vectors within an app instance. The cache key includes faculty input, model identifier and dimensions. With an unavailable model, cached vectors can be used and the remaining profiles are scored by the rules. The embedding budget stops new work after the time limit; an existing call can still use its own timeout.

`AssignmentDeadlineJob` scans for pending overdue assignments, locks and updates each eligible record, and delivers in-app notices without silently choosing a different university. An admin can recall or reallocate. The university acceptance deadline defaults to seven days. The browser's allocation and inbox screens show status and reasons. The admin preserves the final university selection.

<div class="page-break"></div>

## 8. University projects, teams and milestones

The university inbox exposes scoped assigned challenges. Faculty and organization records are shared inputs to an allocation decision and a subsequent project. `PlannedApiService` backs university inbox, public and private department views and faculty replacement. Its name reflects the project's history; its controller implements active endpoints.

Once the university accepts, `CollaborationService` uses its faculty and expertise to build a proposal draft request. If AI is disabled, slow or rejects the input, the Java service supplies a structured template. The editor explicitly requires a saved reviewed proposal. In `ProposalEditor.tsx`, generating a draft, editing it, discarding it and saving are separate actions. An assigned institution can also enter its own proposal.

Project creation uses the challenge's assigned university and an accepted response. The saved proposal changes the challenge to `PROPOSAL_CREATED` only when the supporting resource exists. A team consists of a named `Team` with `TeamMember` records and typed roles. Membership is scoped to the university's faculty context. Project edits and progress are restricted by assignment and project membership rules, while approved reader roles can inspect the workspace.

A milestone includes a title, status, timing and outcome. A completed milestone with nonblank outcome text is the evidence for moving to `PROTOTYPE`. The lifecycle change has its own guard in `WorkflowService` even when the frontend enables a button. Government and industry readers see the project according to their own project scope. Industry project discovery returns project summaries plus scoped support actions.

The key files are `CollaborationController.java`, `CollaborationService.java`, `Project.java`, `Team.java`, `TeamMember.java` and `Milestone.java`. The main frontend surface is `university-pages.tsx`, which contains university inbox, department profile and project workspace. Its requests go through `api.ts` and domain interfaces in `types.ts`.

A practical trace is to inspect `POST /api/challenges/{id}/proposal-draft`, then `POST /api/challenges/{id}/project`, and finally `PUT /api/projects/{id}/team` and the per-project milestone routes. The collaboration integration suite verifies project authorization, resource prerequisites, list scopes and ordinary pledge effects. The university layout suite exercises keyboard and small-screen interaction with representative responses.

<div class="page-break"></div>

## 9. Sponsor-backed pilot negotiation

The sponsor path adds a funding decision before a university commits to a reviewed project. It shares the challenge and eventual project lifecycle with the ordinary path. A sponsor pilot has its own persisted stage and decisions. Keeping these as separate data makes it possible to see the funding negotiation while the challenge remains in its current lifecycle state.

1. An admin invites a university and an industry sponsor for an eligible challenge.
2. The invited university records an estimate and deliverable scope.
3. The selected sponsor returns a funding decision. A partial offer goes back to the university for an explicit decision.
4. When the offer is approved and the proper assignment steps are complete, the university can create the reviewed project.
5. The selected sponsor confirms support through the pilot action, which records a commitment through the collaboration workflow.
6. When a proposal is closed or withdrawn, an admin can release the challenge for ordinary allocation where the state allows it.

`SponsorPilotService` locks the challenge and checks the actor and organization for each action. The service coordinates project and notification writes, while `SponsorPilot` maintains its stage and decision semantics. `SponsorPilotController` exposes an inbox and a per-challenge action endpoint. `SponsorPilots.tsx` renders role-specific options. `NextAction` projects the responsible role and instruction for each active stage. Challenge lifecycle overrides and pilot decision actions are tested separately.

The pilot negotiation includes actions named `INVITE`, `ESTIMATE`, `OFFER`, `ACCEPT_PARTIAL`, `DECLINE`, `WITHDRAW`, `RELEASE` and `CONFIRM`. Relevant offer details are scoped to the authorized participants. While a pilot agreement is active, generic lifecycle routes or unrelated ordinary pledges cannot bypass it. The site's industry and university views use the same role-checked API to present the negotiation.

Two storage structures appear in `V7__sponsor_pilot.sql`: the pilot record and its decisions. A unique challenge-side reference ties the active negotiation to its challenge. The integration suite covers partial and declined decisions, role boundaries and the transition to a committed pledge. The browser sponsor journey goes further through fulfillment, deployment and citizen follow-up.

<div class="page-break"></div>

## 10. Pledges and fulfillment accounting

Industry organizations can record funding or supported non-funding contributions through the project API. A funding commitment requires a positive amount and a currency. Non-funding commitments can be tracked with quantity and unit when supplied. Money and measurements use decimal types, with compatible precision constraints in Java and SQL. The UI presents currencies and units separately when displaying related commitments.

An ordinary pledge creation includes a client-generated UUID `submissionKey`. The key is scoped to the project and industry organization. The first accepted write returns HTTP 201. An identical retry returns 200 with the existing commitment; a different request using the same key returns 409. The application uses a persisted uniqueness constraint and validates replays. This supports a safe retry if a client never received the first success response.

The fulfillment subsystem records deliveries and receipts as a stream of `pledge_entry` rows. The industry side can report delivery, and the university can acknowledge part or all of a given installment. A receipt points to its delivery. Each operation has a scoped key, and the service locks the relevant resource while recalculating limits. The checks are intended to keep reported deliveries below the commitment and acknowledgements below each delivery. Private audit fields record the actor and timestamp.

| Display value | Meaning |
| --- | --- |
| Promised | The original pledge quantity or funding amount. |
| Delivered | Sum of committed delivery entries. |
| Received | Sum of university receipt entries. |
| Remaining | Promised minus delivered for measurable pledges. |
| Awaiting receipt | Delivered minus received. |

Legacy unmeasured support can still be shown. `V8` introduced measurement fields and ledger rows. `V11` added ordinary pledge replay keys while retaining historic rows. Sponsor pilot confirmation is a separate action even when it creates a pledge. The Java API uses `BigDecimal` for calculations and the browser uses the fulfillment values supplied by the server.

Use `PledgeForm.tsx` for pledge creation and `PledgeFulfillment.tsx` for delivery, receipt and refresh behavior. On the server, the creation path is in `CollaborationService` and the ledger path is in `FulfillmentService`. The browser and service tests check retry behavior, scope, installment totals and concurrent submissions. No connected payment processor or automatic payout workflow appears in the source.

<div class="page-break"></div>

## 11. Government review, analytics and citizen follow-up

Government members can browse scoped project work, review evidence and advance from prototype through pilot, deployment and impact evaluation. Reasons are required for pilot and deployment, and impact evaluation writes a summary to the project. The challenge timeline displays lifecycle events and changes derived from the server. At the end of a deployment, the citizen can confirm that it fixed the issue or raise a private follow-up.

`ChallengeFollowUpService` handles the issue flow after a report is deployed. It checks the submitter and status, persists the issue with a submission key, and makes outstanding items available to government reviewers. The government actor records a review note, and notification and history writes share the transaction. The citizen, an admin and authorized government users have scoped access. The public challenge view does not expose private explanatory text.

`AnalyticsService` runs grouped repository queries for reports, commitments and lifecycle events, then maps returned projections to a dashboard response. It exposes counts by state, district and category, plus university participation, industry pledges, funding by currency and stage-duration observations.

- **Report counts** include submitted records according to the grouped queries. The dashboard's unique-incident count subtracts reports merged into another challenge.
- **Status groups** classify deployed and impact-evaluated items as resolved, rejected items as rejected, and the remaining states as open for the dashboard.
- **Funding totals** group by currency. They represent recorded commitments and should not be mixed with fulfillment, payments or converted currency.
- **Stage averages** use event history and include sample counts. Government staff can read an average alongside its number of observations.
- **Follow-up records** are private case communications. They remain distinct from the public impact description.

`government-pages.tsx` renders these values using Recharts and tables. Its views support sorting, pagination, refresh and empty states. `ChallengeFollowUps.tsx` renders the thread and scoped controls on challenge detail. Repository projections support quick aggregation without materializing every entity, although the database still scans or aggregates an increasing amount of history as the dataset grows.

The primary source files are `AnalyticsController.java`, `AnalyticsService.java`, `ChallengeEventRepository.java`, `ChallengeFollowUpController.java` and `ChallengeFollowUpService.java`.

<div class="page-break"></div>

## 12. Phone authentication and JWT sessions

A development user enters a phone number, requests an OTP and submits the code. `AuthController` routes anonymous registration and verification requests. `AuthService` creates or looks up the user and delegates one-time credential state to `OtpService`. `AccountOtpRepository` stores the active OTP state in the database so application instances can share expiry, attempts and resend state.

The service stores a keyed digest rather than the raw phone code. Failed verification attempts are deliberately committed when required so they count across requests. The application config defaults to a five-minute OTP lifetime, five attempts and a 30-second resend delay. Development overrides the resend delay to zero by default for scripted walkthroughs. A successful verification issues an HS256 JWT. `AuthConfig` supplies signing and verification keys and checks current account state and credential version. A deactivated account's old bearer token fails on the next authenticated request.

`MockOtpDelivery` writes development codes to the Spring log for local tests and demos. `UnavailableOtpDelivery` handles the current production phone adapter and returns an unavailable result. This affects the first admin bootstrap and operational recovery, even if the database and application start normally. Deployment needs an approved way for required roles to authenticate.

`SecurityConfig` permits a narrow set of unauthenticated API methods, enables a stateless bearer flow, sets CORS handling and applies method authorization. It maps the JWT role claim into a Spring role authority. Controller and service-level scoping then check whether the role can access the particular resource. Public lookup can return 404 for a private challenge. Authentication handling distinguishes expired or invalid tokens from a signed-in user with the wrong role.

On the React side, `session.ts` stores a token in browser session storage, clears an expired token, and signals session changes to `AuthProvider`. A 401 for the currently used token can clear the session. `RoleGuard` helps users navigate to sign-in or a role-appropriate denial screen. UI controls can guide the user; the Spring API remains the enforcement point.

Development logs and browser failure artifacts can contain synthetic codes, test identities and request activity. Keep them in private local directories. Use the production profile and a generated secret for any permanent environment.

<div class="page-break"></div>

## 13. Email identity and partner onboarding

Email identity is enabled with a Spring flag and a frontend build flag. The API can register citizens, send activation links, complete password setup, issue an emailed sign-in code, verify the code and reset a password. The frontend supports activation, reset and account-link screens. Production configuration validates the approved public origin and expects HTTPS and STARTTLS for email delivery.

`EmailIdentityService` uses Spring's PBKDF2 password hashing. Activation, password reset and login code state are persisted as purpose-specific email challenges. The challenge and user credential versions protect post-reset access. The service rotates or invalidates relevant state when credentials change, which affects active web sessions. `IdentitySecrets` derives keyed values for email identities. `IdentityLimit`, `IdentityBucket` and `IdentityCleanup` support durable issuance limits and expiration cleanup. `EmailMail` uses the configured sender, origin and SMTP transport.

Universities and industry organizations can apply for access. `PartnerApplicationService` records the submission and issues a private status reference. An admin verifies the applicant's affiliation and selects an approved organization of the required type. Approval creates or links an account under the institution's rules, and the approved applicant can request an activation resend if delivery fails. `PartnerApplications.tsx` implements applicant and reviewer screens.

Existing eligible accounts can link an email after fresh phone sign-in or through an operator-assisted enrollment. Enrollment preserves the user UUID, so reports, projects and notices continue to point to the same identity. Completion invalidates previous sessions and disables the old phone sign-in path for that account. This makes a rollback to software with older credential rules risky. Approval and delivery are distinguishable outcomes in the API.

`ProductionOnboarding.java` uses a non-web Spring command. It reads operator-supplied JSON from standard input and supports `bootstrap-admin`, `add-organization`, `deactivate` and `link-email`. It uses the same migrations on the target database. A bootstrap admin record does not itself establish a usable sign-in path. Current README limitations include managed Admin and Government sign-in and real institutional delivery acceptance.

The local `scripts/dev-email.sh` starts a Python 3.11 SMTP capture so synthetic activation links and codes can be used safely during local testing. It creates a separate H2-backed backend and Vite server.

<div class="page-break"></div>

## 14. React routing, data and interaction

`main.tsx` mounts React and applies global CSS. `App.tsx` defines shared layout, navigation and browser routes. `page-routes.ts` holds the route and role catalogue, `routes.tsx` provides role guards, and `auth.tsx` and `auth-context.ts` connect the current account to protected screens.

The public flow uses `public-pages.tsx` for landing and explorer, with `explorer-filters.ts` for URL-backed filters. `ChallengeDetail.tsx` composes the report, timeline, next action and participant-specific panels. Citizen screens in `citizen-pages.tsx` show sent reports and notifications. `admin-pages.tsx` handles review queues, matching and account provisioning. Specialized files cover university, industry, government, sponsor pilots and pledge fulfillment.

`api.ts` assembles the API origin and adds the `/api` prefix. It encodes path IDs and query parameters, adds bearer authorization and sends JSON or multipart. It maps server errors into `ApiError` containing status, code and field errors. Binary methods return blobs for authorized media. `types.ts` models frontend assumptions about the API response; the fresh integration and browser tests are the evidence that those assumptions agree with the Java API.

Browser behavior is built with standard controls, custom CSS and feedback components. Common patterns include labelled fields, focus after errors and action completion, keyboard-operable forms, paginated lists and an explicit empty state. The layout tests check 1280 px and 320 px layouts for important role flows. Responsive Chromium fixtures do not cover every device and assistive technology.

The variable `VITE_API_URL` must contain an origin such as `https://platform.example.org`, since requests append `/api`. `VITE_EMAIL_AUTH_ENABLED` is embedded at build time. Switching these values for deployed users requires building the bundle again. The frontend output uses hashed filenames for assets and a small HTML entry point.

The Spring static HTML files are a separate set of legacy shells. The public production proxy should serve the React bundle and return its HTML entry point for known client navigation. `/api/*` must continue to reach Spring so application status codes and JSON remain intact.

<div class="page-break"></div>

## 15. FastAPI and the Java AI boundary

| FastAPI route | Input and output |
| --- | --- |
| `GET /health` | Service status, configured mode and confidence field. |
| `POST /classify` | Title and description to platform category, urgency and confidence. |
| `POST /embed` | Text to a numeric vector, model name, dimensions and confidence. |
| `POST /transcribe` | Base64 audio, MIME type and language to text, language and confidence. |
| `POST /draft-proposal` | Challenge and university context to draft proposal and confidence. |

`main.py` registers routes and standard validation or unavailable responses. `schemas.py` defines Pydantic input and output models. `settings.py` reads environment flags. `services.py` selects deterministic mock adapters or explicitly configured local real adapters. Requests to an unavailable selected capability can return HTTP 503 with a machine-readable payload; invalid input results in 422. A basic health success confirms service availability. It does not load and exercise every optional model.

`HttpAiClient.java` is the outbound Java adapter and validates returned fields, including the contents and metadata of vectors. `ChallengeEnrichment.java` applies the confidence threshold and controls manual review. Java also checks the results of transcription and drafting. The timeout defaults to 2 seconds, and there is an independent ranking embedding budget. `AI_CONFIDENCE_THRESHOLD` defaults to 0.70. Operational metrics count calls and fallbacks by fixed operation tags.

| Failure or uncertainty | User-facing outcome |
| --- | --- |
| Classification or embedding unavailable | Report persists and can be reviewed manually. Duplicate suggestions may be unavailable. |
| Faculty vector unavailable | Uses role-neutral ranking rules and any compatible cached vectors. |
| Transcription unavailable or low confidence | Citizen can enter and review text manually. |
| Proposal drafting unavailable | University receives a structured template, reviews and saves its proposal. |

Payloads can contain sensitive report text or audio. Keep the inference service reachable only by its intended clients. With local providers, model weights, processes and sockets live on the deployer's machine or private network. The core remains responsible for publication decisions and stored workflow state. Real and mock outputs share a contract so the same workflow can exercise fallback without changing product authorization.

<div class="page-break"></div>

## 16. Local model adapters and evaluation

Mock mode uses a deterministic keyword classifier, a hash-derived vector, a speech stub and fixed proposal prose. It is useful for contract and workflow tests. For quality checks, the repository has separate synthetic fixtures for classification, semantic duplicate pairs, speech and assisted drafting. The evaluation script reports numeric results and draft samples.

| Runtime option | What the adapter does |
| --- | --- |
| `deberta-minilm` | Combines local category inference and semantic signals. The ONNX/tokenizer runtime is optional and verified files are loaded lazily. |
| `qwen-civic` | Calls a local llama.cpp embedding server over a Unix socket. It sends a focused prompt, uses an input prefix limit and combines normalized 1,024- and 512-component views. |
| `whisper-base-en` | Uses PyAV and faster-whisper on CPU with local verified model files. Decodes bounded audio to 16 kHz mono. Supports English, up to 1 MiB and 30 seconds. |
| `qwen-constrained` | Runs a pinned local Qwen model with a limited assessment-method selection and renders the result into a Python template for human review. |

`local_models.py` contains encoder implementations and evaluation candidates such as MiniLM, E5, BGE and category prototypes. Some candidates remain available to `evaluate.py` without being exposed as a configurable production provider. `local_embeddings.py` bounds and checks the Qwen response. `local_speech.py` validates MIME and encoded size, limits decoded samples, then derives a routing score from segment probabilities. `local_draft.py` checks the model hash, invokes the solver and accepts a recognized method.

The main duplicate test fixture represents 28 reports across seven categories, 14 duplicate pairs and 378 possible pairs. Holdout and acceptance files vary the wording and include closely related incidents that should remain separate. The evaluator uses the platform confidence and cosine cutoffs and reports precision and recall. Speech word error rate counts edits after normalizing words. Draft fixture output still requires review for factual grounding and suitability.

Fresh mock results appear in Section 19. The AI README records historic MiniLM and E5 experiments and model verification commands. Synthetic English tests are evidence for reproducing code behavior. Real deployment quality also needs representative citizen languages, recording conditions, varied districts, inference latency and a human review workload measurement.

<div class="page-break"></div>

## 17. Data model and Flyway migrations

Core relationships tie `app_user` to an `organization`, `challenge` to its submitter and assigned university, and `project` to its challenge and university. Teams and milestones hang off projects. Commitments and ledger entries hang off pledges and projects. Events and notifications persist the progress seen by each actor. Private communications and audit rows are additive records rather than fields on a public text payload.

| Migration | Change |
| --- | --- |
| V1 initial schema | Organizations, users, faculty and expertise, challenges, challenge events, projects, teams, team members, milestones, pledges and notifications. |
| V2 challenge intake | District, affected population, photo/audio paths and citizen confirmation timestamp. |
| V3 matching | Duplicate and reassignment flags plus assignment history. |
| V4 matching reads | Indexes supporting overdue checks, vector candidates, lifecycle history and project reads. |
| V5 account OTP | Database-backed phone OTP state. |
| V6 challenge clarification | Private question and reply history. |
| V7 sponsor pilot | Sponsor agreement, decision rows and active challenge linkage. |
| V8 pledge fulfillment | Quantity and unit plus delivery and receipt ledger. |
| V9 challenge follow-up | Private post-deployment issues and government review. |
| V10 published transcript | Citizen-reviewed transcript text. |
| V11 ordinary pledge retry | Scoped submission key for safe retries. |
| V12 challenge publication | Audio privacy, moderation flags and publication review history. |
| V13 email credentials | Email and password fields, credential version, email challenges and issuance limits. |
| V14 partner application | Partner application details, private reference and review state. |

`BaseEntity` provides common persisted identity and creation timestamps. `MutableEntity` covers records that carry an updated timestamp. UUIDs identify domain resources across tables and API boundaries. Service checks implement actor and state constraints. SQL foreign keys, unique keys, checks and indexes provide further guarantees even when multiple application instances write concurrently.

`spring.jpa.hibernate.ddl-auto=validate` means Hibernate checks that mappings match the schema applied by Flyway. It does not create the production schema from Java entity changes. Add a new numbered migration for schema changes and preserve SQL already applied to deployed databases. Flyway records applied checksums in `flyway_schema_history`. [Flyway validation](https://documentation.red-gate.com/flyway/reference/commands/validate)

<div class="page-break"></div>

## 18. Running the project locally

Start with Java 21, Maven, supported Node/npm and Python 3.11 or later. The repository constraints support the project and optional test distributions. From the repository root:

```sh
python3 -m venv ai-service/.venv
ai-service/.venv/bin/python -m pip install -c ai-service/constraints.txt -e './ai-service[test]'
(cd frontend && npm ci)
```

Start the following in separate terminals. Keep the development OTP log private.

```sh
(cd ai-service && AI_MODE=mock .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000)
```

```sh
umask 077
SPRING_PROFILES_ACTIVE=dev EMAIL_AUTH_ENABLED=false AI_BASE_URL=http://127.0.0.1:8000 \
  mvn -f core-platform/pom.xml spring-boot:run 2>&1 | tee /tmp/sih-core.log
```

```sh
cd frontend
VITE_API_URL=http://localhost:8080 VITE_EMAIL_AUTH_ENABLED=false \
  npm run dev -- --host localhost --port 5173 --strictPort
```

Visit `http://localhost:5173`. Spring health, Swagger and the AI health route are available on their respective service ports. The five dev accounts end in `0000` through `0004` with the documented `9000000000`–`9000000004` numbers, in citizen, admin, university, industry and government order. Use the fresh code from the core log. The dev seeder adds fictional Jharkhand reports and institutions. Environment-specific frontend overrides in an existing checkout can affect the effective API origin. Setting explicit flags as shown makes the run reproducible.

For combined email and phone testing, use `./scripts/dev-email.sh`. It requires Python 3.11 with the shipped development SMTP capture module. The launcher prints its own private log directory and default frontend address `http://localhost:5174`. Stop the development stack to reset the in-memory database. Existing files in the configured upload root can outlive that database, so isolate run-specific test uploads.

<div class="page-break"></div>

## 19. Verification results

The review used macOS ARM64, Java 21.0.9, Maven 3.9.11, Node 26.0.0, npm 12.1.0, Python 3.12.0 and Playwright 1.65.1. The packaged JAR contained Tomcat 10.1.62, Flyway 10.10.0, H2 2.2.224 and pgJDBC 42.7.4. The database rehearsal used locally installed PostgreSQL 18.6 with disposable databases. The repository's Docker workflow uses PostgreSQL 16. Docker's daemon was unavailable on this host.

| Check | Result |
| --- | --- |
| Maven clean verify with Java 21 | **801 passed**, zero skipped; packaged executable JAR. |
| Python pytest | **18 passed, 1 skipped**. The decoder test needs optional PyAV. |
| ESLint, TypeScript and Vite | All passed. Production bundle generated. |
| Vitest | **297 passed** across 11 test files. |
| Playwright | **22 passed**. 11 intercepted layout tests, 9 live role journeys, 1 live outage test and 1 live local SMTP onboarding test. |
| PostgreSQL | **32 passed**. Workflow 2, durability 1, onboarding 1, email mode 6, clarification 2, publication 2, follow-up 2, pilot 4, fulfillment 5, and matching/analytics 7. |
| PostgreSQL recovery | Compared all rows in four fixture tables and both restored attachment files and permissions against the originals. |
| HTTP smoke script | Both modes stopped at the anonymous read of a submitted report with 404. Both completed with the submitter token added to that read in a temporary copy. |
| Local DeBERTa–MiniLM classification | **27/28** correct (96.43%). At confidence ≥0.70, 26/27 of the accepted predictions were correct on the synthetic classifier-check set. |

### AI behavior on mock fixtures

| Evaluation | Fresh result | Interpretation |
| --- | --- | --- |
| Classification | 21/28 correct (75%); 18 at or over cutoff, with 17 correct among them. | Useful as a stable test baseline. It falls below the documented 85% quality target. |
| Duplicate embeddings | 2 true positives, 29 false positives, 12 false negatives, 335 true negatives; 6.45% precision and 14.29% recall. | Deterministic vectors support workflow testing. These metrics fall below the documented 90% precision and 80% recall targets. |
| Transcription | 19 word errors across 21 reference words in three clips (90.48% WER). | Demonstrates why the mock text must not be used for live transcription. |
| Drafting | Three templates generated; self-reported confidence was 0.86 for each. | The run exercised rendering. The confidence field is not an independent measure of draft quality. |

Initial sandboxed Java execution could not attach Mockito, and a retry with a preloaded Byte Buddy agent encountered blocked loopback sockets. The successful clean Java run used the same agent on a temporary source checkout with local socket access. Three PostgreSQL suites require the guarded database name `sih_workflow_test`; initial naming failures were corrected and those suites passed on rerun. The build emitted a Vite chunk-size advisory for the 894.23 kB minified JS output (260.88 kB gzip).

<div class="page-break"></div>

## 20. Test coverage and reproduction

| Layer | Reproduce and interpret |
| --- | --- |
| Java default | `mvn -f core-platform/pom.xml clean verify` compiles, runs the default JUnit suites and packages Spring. Tests include H2 with PostgreSQL compatibility mode, MockMvc, simulated users and local HTTP stubs. |
| Python | `(cd ai-service && .venv/bin/python -m pytest -q -rs)` exercises FastAPI validation, capability selection, vector contracts, mock outputs and evaluation math. Optional audio decoding requires `local-speech`. |
| Frontend | Run `npm run lint`, `npm run build` and `npm test` in `frontend/`. The TypeScript build and jsdom tests exercise types and UI behavior independently. |
| Browser | Start the relevant frontend and services; set `SIH_CORE_LOG` and `E2E_BASE_URL` if needed. Run `npm run e2e`, with `e2e:fallback` on a separate outage setup and `e2e:email` against a local mail capture. The role-layout suites use synthetic API responses. |
| PostgreSQL | Run `./scripts/postgres-workflow.sh` with Docker available. Modes are `workflow`, `recovery`, `durability`, `onboarding`, `email`, `matching`, `clarification`, `publication`, `followup`, `pilot` and `fulfillment`. |
| HTTP smoke | `python3 scripts/e2e.py --core-log /tmp/sih-core.log --ai up` or `--ai down` against an isolated dev environment. Section 27 describes a mismatch found in the current script. |

The Java state-machine tests explore allowed and rejected combinations. Integration classes cover authentication and access, challenge creation, AI response contracts, merge/assignment behavior, project and pledge operations, analytics and private follow-up. Explicit PostgreSQL modes cover migrations against existing data, races, rollback, restart persistence and operator access. The Java test appendix names each suite and fixture.

Vitest checks component validation, handling of errors, private content, retries and permission UI. Playwright uses a single Chromium worker and stores a trace and screenshot on failure by default. The main live journey includes report submission, duplicate handling, assignment, reviewed proposals, industry support and government action, plus separate clarification, consent and sponsor journeys. Browser fixtures intercept the API and test supported layouts, keyboard controls, focus and recovery at 320 and 1280 pixels.

The PostgreSQL restore rehearsal compares serialized rows in project, challenge, challenge event and notification tables and checks two private attachment byte streams against the originals. This does not verify a target host's recovery window or storage provisioning. Run that drill on the intended infrastructure and measure time to a working application.

<div class="page-break"></div>

## 21. Permanent database on a local or single host

A durable database is already supported. The normal development profile uses `jdbc:h2:mem:sih`, which loses state when the JVM exits. Production uses PostgreSQL. For a fresh installation, Flyway creates the tables and Hibernate checks them when Spring starts. You do not need to rewrite repositories or change the frontend API.

From the repository root, select Java 21 and build the JAR. Set a private password and a separate JWT secret. The following uses Bash or Zsh and creates a new staging database with Compose.

```sh
mvn -f core-platform/pom.xml clean verify

export DB_PASSWORD="$(openssl rand -hex 24)"
export JWT_SECRET="$(openssl rand -hex 32)"
docker compose --profile database up -d --wait postgres

export SPRING_PROFILES_ACTIVE=prod
export DB_URL='jdbc:postgresql://127.0.0.1:5433/sih'
export DB_USERNAME=sih
export UPLOAD_DIR="$HOME/.local/share/sih-platform/uploads"
mkdir -p "$UPLOAD_DIR"
chmod 700 "$UPLOAD_DIR"
export CORS_ALLOWED_ORIGINS='http://localhost:5173'
export AI_BASE_URL='http://127.0.0.1:8000'
java -jar core-platform/target/core-platform-0.0.1-SNAPSHOT.jar
```

Save the selected credentials in a restricted environment file or secret store before ending the shell. If the Compose volume was already initialized, the database retains its existing account password. Starting again with a newly generated environment variable does not change that existing password. Reuse the stored credentials or rotate them deliberately within PostgreSQL.

The Compose service publishes the database at loopback port 5433 and stores data in the named `postgres_data` volume. Container-internal clients on its Compose network would use the service name and port 5432. A normal `docker compose --profile database down` leaves the volume available. A volume-removal operation deletes the data on that volume.

Once the service starts, check `/actuator/health`, the migration history and one deliberately created staging record. Restart Spring and PostgreSQL and confirm the record and a private attachment remain readable. A fresh production database has no demo accounts. Use the operator workflow on Section 22. If there are existing H2 records worth keeping, read Section 23 before closing the dev process.

<div class="page-break"></div>

## 22. Managed PostgreSQL and production configuration

Production can use managed PostgreSQL or a persistent self-hosted PostgreSQL server. Provision the database on a private network and allow connections from the Spring runtime. Configure certificate and hostname validation as supported by the provider. For pgJDBC, a typical URL is shown below. The CA file and service host must match the provider's published details. [pgJDBC SSL configuration](https://jdbc.postgresql.org/documentation/ssl/)

```sh
export SPRING_PROFILES_ACTIVE=prod
export DB_URL='jdbc:postgresql://db.example.org:5432/sih?sslmode=verify-full&sslrootcert=/etc/sih/db-ca.crt'
export DB_USERNAME=sih_app
export UPLOAD_DIR=/var/lib/sih/uploads
export CORS_ALLOWED_ORIGINS='https://platform.example.org'
export SERVER_ADDRESS=127.0.0.1
```

Inject `DB_PASSWORD` and `JWT_SECRET` from the deployment secret store. Share the signing secret among instances that must recognize the same sessions. The runtime database account needs schema usage and data permissions and, with application-started Flyway, authority to execute its pending migrations. Use a controlled migration role if your institution separates schema changes from runtime privileges, and rehearse that arrangement with the packaged release. The repository does not ship a separately packaged migration job.

Check `flyway_schema_history` for successful migrations through V14 on this revision. Start the application and confirm Hibernate validation and health. Use one managed environment or separate provisioned volumes per development, test and production deployment.

The repository supports a non-web command to bootstrap the first admin and approved organizations. Review the JSON shape and operators in `README.md`. Run it against the confirmed database.

```sh
java -Dloader.main=in.sih.operator.ProductionOnboarding \
  -cp core-platform/target/core-platform-0.0.1-SNAPSHOT.jar \
  org.springframework.boot.loader.launch.PropertiesLauncher \
  bootstrap-admin < /secure/path/first-admin.json
```

The same launcher accepts `add-organization`, `deactivate` and `link-email`. Store operator inputs and returned UUIDs in restricted records. When using email onboarding, configure `EMAIL_AUTH_ENABLED`, `EMAIL_PUBLIC_ORIGIN`, `EMAIL_FROM` and the SMTP settings as well as the frontend flag. Plan which authorized people can actually sign in and perform admin and government work before accepting citizen submissions.

<div class="page-break"></div>

## 23. Preserving data from an existing installation

Decide what data must be retained before switching from H2. If the current content is synthetic dev seed data, create a clean production database and bootstrap approved accounts and institutions. If a live H2 process has irreplaceable records, preserve that process and establish a write freeze before exporting. A previous H2 JVM restart usually means its in-memory records have already been lost. Old upload files alone cannot reconstruct owner, report or publication state.

H2 and PostgreSQL use different engines even when H2 runs in PostgreSQL compatibility mode. Production initialization creates the intended destination schema but does not import dev records. The repository has no general H2-to-PostgreSQL data copy command. Treat migration as an explicit export, transform and load task.

1. **Inventory the source.** Confirm the actual datasource and schema revision, record table counts and UUID relationships, identify seed records, and include all attachment material that must be retained. Restrict access to the export and exclude temporary OTP material where policy permits.
2. **Prepare a private destination.** Start the target at the same application revision and apply the tracked Flyway migrations to an empty database. Stop the application before bulk import. Keep Flyway's destination-managed history.
3. **Map data with an auditable, repeatable conversion.** Preserve entity UUIDs, references, timestamps, decimal scale and identity state. Load organizations, users and faculty before dependent challenges and projects. Resolve self-references and active sponsor-pilot links using a planned second write where necessary. Explicitly decide how to handle seeded accounts and imported credentials.
4. **Copy attachments.** Preserve bytes, permissions and absolute paths, or audit every path rewrite against the new upload root. Check the corresponding report and attachment types and confirm authorized reads. Ensure the destination mount will survive deploys and reboots.
5. **Reconcile and cut over.** Compare counts, key relationships and representative records. Confirm roles, publication, analytics, notifications, ledger totals and credential policy. Pause writers, capture the final consistent export, switch the app runtime configuration, verify, then open intake.

If the source is already PostgreSQL, use a PostgreSQL dump and restore or the managed provider's migration option. Retain its Flyway history and pair the database recovery point with the files. Rehearse the transition with disposable copies before scheduling downtime. Plain `pg_dump` reads PostgreSQL; it can be used after migration and for future backups. [PostgreSQL pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html)

<div class="page-break"></div>

## 24. Backup, restore and rollback

Back up the database and the private upload directory together. PostgreSQL can capture a consistent database snapshot during normal traffic. A separate filesystem copy can represent a different moment. Pause all writers across application instances, scheduled jobs and onboarding tools while taking the paired snapshots. A storage snapshot mechanism can also work when the deployment establishes a common recovery point. Store copies off-host with restricted access and encryption.

In the example below, `PGDATABASE`, `PGHOST` and `PGUSER` refer to the database selected for the backup or restore. Supply credentials through a restricted credential mechanism and use a writable private backup directory.

```sh
umask 077
pg_dump --format=custom --file=/secure/backup/sih.dump
tar -C "$(dirname "$UPLOAD_DIR")" -czf /secure/backup/uploads.tar.gz \
  "$(basename "$UPLOAD_DIR")"
```

Restore into a fresh rehearsal database and a private filesystem location. Arrange for the restored app to see files at their recorded absolute paths. For hosted targets, establish the needed database ownership and privileges before the import.

```sh
pg_restore --exit-on-error --dbname=sih_rehearsal /secure/backup/sih.dump
tar -xzf /secure/backup/uploads.tar.gz -C /secure/rehearsal
```

Check database counts, event history, active users and permissions. Read actual photos and audio through authenticated API routes, compare stored file bytes for representative reports, and check that private reports and media stay private. Restart the app against the restoration, inspect health, and verify fresh writes in the rehearsal environment. A full deployment recovery includes service configuration, secrets, frontend build, the same private path mapping and operational access. Database dumps do not include application files or cluster-level role provisioning. [PostgreSQL pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html) · [PostgreSQL pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html)

Track recovery point objective (the maximum acceptable data loss) and recovery time objective (the maximum accepted outage). Retain the previous artifacts. If the candidate has already applied a schema change or upgraded credentials, verify compatibility before restarting a previous JAR against the current database. When restoring an older snapshot, keep writers paused and account for data created after that snapshot before deciding to resume.

<div class="page-break"></div>

## 25. Web and service deployment

A straightforward first deployment uses a reverse proxy and HTTPS, a static React site, one Spring instance, a persistent upload volume and a private PostgreSQL endpoint. The optional AI service can run on the same host or on a privately reachable service. Choose a topology that meets the institution's storage and identity needs. A public reverse proxy must route browser traffic to the correct service.

```sh
(cd frontend && npm ci && \
  VITE_API_URL=https://platform.example.org VITE_EMAIL_AUTH_ENABLED=true npm run build)
mvn -f core-platform/pom.xml clean verify
```

Publish `frontend/dist/` to the selected static web root. Serve hashed assets with appropriate caching and serve the SPA entry point for client routes. Route `/api/` to Spring before SPA fallback. Restrict operator endpoints such as metrics and OpenAPI UI to intended access paths. Set explicit origin, host and upload-size allowances. The proxy must accept a valid multipart request within the application's own limits, and an API 404 must preserve its JSON body. If email is disabled, set the corresponding frontend and backend flags to false.

Run Spring with a host service manager, Java 21 and verified artifact checksums. Create the upload mount before starting the core, under the service identity. On a single host the proxy can forward to Spring on loopback. Multiple Spring instances need the same absolute upload mount, credentials and database. Schedule JVM, database, disk and optional AI monitoring. Avoid exposing PostgreSQL, FastAPI and private model sockets to the public internet.

In staging, run a new sign-in for every required role. Submit a synthetic report, record consent, confirm directory permissions and attempt private and public reads as appropriate. Exercise admin moderation, allocation, project creation, an ordinary pledge retry, government review and audit visibility. Verify a real selected email provider with institution-owned test addresses if the email feature will be enabled. Simulate AI failure and confirm that manual intake remains available.

Record the revision, JAR and frontend build hashes, schema versions, runtime versions, host settings and any optional model files. Keep actual secrets out of the repository and frontend build. The production example in Section 22 shows a TLS-validated database URL with a CA file. Replace placeholder domains and paths with confirmed environment values.

<div class="page-break"></div>

## 26. Operations, privacy and performance

`ApiExceptionHandler` handles expected validation and application exceptions and returns an `X-Request-Id` for unexpected 500s. Operators can correlate the request ID with the sanitized server log. It logs location and exception type while avoiding raw request payload data. Frontend `ApiError` unwraps structured API warnings and field-level errors. The hashed browser chunk then presents user-facing help rather than a stack trace.

| Signal | Operator interpretation |
| --- | --- |
| Spring `/actuator/health` | Process and configured subsystem readiness, including configured disk-space path in production. |
| AI `/health` plus capability tests | Inference server state and actual model readiness. |
| `platform.ai.calls` and `platform.ai.fallback` | Usage, duration and fallback by operation. Sudden fallback growth can mean an unavailable or slow provider. |
| `platform.assignments.overdue` | Deadline job has marked overdue assignments for follow-up. |
| `platform.moderation.oldest.pending` | Age of the oldest report still in the moderation queue. Add queue depth and intake throughput context. |
| OTP and email failure counters/timers | Delivery outcomes by operation. Confirm receipt separately with synthetic credentials. |
| Database and upload disk usage | Protect successful intake, restore and attachment reads as data grows. |

The matching and dashboard tests track query and work counts rather than enforcing strict latency. Repository indexes cover relevant candidates, assignments, events and project reads. Numeric ranking can still touch many profiles, and dashboard aggregation works across historical data. The root README contains local before/after measurements and a dev fixture size. They do not establish latency on production-scale data. The intake rehearsal tool can drive a controlled burst and report outcomes; run on staging with realistic volumes and assigned operators for moderation.

Stored reports may include names, approximate coordinates, private links and raw audio. Avoid using production material in test fixtures, logs or analytics exports. Apply institutional retention policy to both database rows and backups. Public publication needs scoped media controls, private clarification and follow-up, and careful proxy caching of authenticated responses. Browser navigation checks and source inspection are a starting point for an accessibility review on supported devices.

The application bounds some external work, including timeouts and upload sizes. Release verification should also measure SMTP quota headroom, slow AI fallback, database connection limits, backup restore time and the human moderation queue's ability to absorb a surge.

<div class="page-break"></div>

## 27. Release findings and remaining acceptance

- **Production sign-in is a separate launch blocker.** The production phone adapter returns unavailable; dev OTP and SMTP capture establish behavior locally. Confirm a usable approved sign-in path for Admin and Government as well as the public-facing roles.
- **The HTTP smoke script has a stale access expectation.** It reads the retained report anonymously before validation, so Spring correctly responds with 404. The temporary diagnostic changed that single read to use the citizen JWT. It verified the remaining flow in both AI modes through impact evaluation and citizen confirmation.
- **Update the JDBC driver before rollout.** The fresh JAR contains pgJDBC 42.7.4. Upstream has since released 42.7.15 with security fixes covering earlier versions. Validate a patched driver in the production-like PostgreSQL suite, including TLS, then record the dependency scan for the complete release. [pgJDBC 42.7.15 release notes](https://jdbc.postgresql.org/changelogs/2026-11-23-42.7.15-release/)
- **Staging evidence still needed.** Confirm the packaged PostgreSQL 16 Docker path, real SMTP, remaining model runtimes, device/assistive-technology support and target-host load and recovery. The fresh database checks ran on PostgreSQL 18.6.

A minimum release check for permanent hosting should cover four concrete milestones:

1. **Storage readiness.** PostgreSQL starts from a clean provisioned database, all Flyway migrations apply, the service validates the schema, and data and attachments survive restart.
2. **Human access.** Every required role has an approved authentication path; the first production admin, government reviewers, citizens and partner organizations can sign in and receive required notifications or codes. A documented replacement-admin operation works.
3. **Citizen safety and continuity.** Private/public media gates, stalled report handling and AI fallback are checked on production-like infrastructure, across approved target browsers. Test real email delivery only with authorized addresses.
4. **Release and recovery evidence.** Tag artifacts, scan the resolved release dependencies, rehearse recovery and rollback, and verify staging load, queue capacity and target-device accessibility.

**Source boundaries.** The scan treats version-controlled code, manifests, fixtures and docs as the project. It inventories local ignored categories but excludes installed dependency trees, caches, Git internals, generated build output, ignored secrets and private upload contents from the written file reference. Test suites used disposable development or database resources. Staging and production credentials, deployment policy and real citizen data are outside the reviewed evidence.

For a reader learning the codebase, follow one report end to end. Open the submission form and API wrapper, then the controller, challenge service, workflow service and repository. Repeat the exercise with an ordinary pledge and see how the resource is persisted before the lifecycle can advance. Finally, create a local PostgreSQL staging instance and inspect Flyway's change order and the application log as the schema comes up.

The appendices provide shortcuts for finding the relevant file or route. Paths are relative to the repository root unless a common prefix is shown in the section heading.

<div class="page-break"></div>

## Appendix A.1 — Identity, intake and publication routes

Methods and paths below summarize the primary API surface. Paths in the same row share a handler area. The Java controllers and security filters define exact scopes and response contracts.

| Method and path | Owner and purpose |
| --- | --- |
| POST `/api/auth/register` | Anonymous citizen phone registration. |
| POST `/api/auth/otp/request`, `/api/auth/otp/verify` | Issue a code for a phone; verify it and return a session token. |
| POST `/api/auth/email/register` | Request citizen email registration. |
| POST `/api/auth/email/activation/request`, `/activation/complete` under `/api/auth/email` | Resend and complete email activation. |
| POST `/api/auth/email/password-reset/request`, `/password-reset/complete` under `/api/auth/email` | Start and complete password reset. |
| POST `/api/auth/email/login`, `/login/resend`, `/login/verify` under `/api/auth/email` | Verify password, reissue a code and exchange a code for a JWT. |
| POST `/api/auth/email/link` | Start eligible authenticated account enrollment. |
| POST `/api/partner-applications`, `/api/partner-applications/status` | Apply and check private status using a reference. |
| GET `/api/admin/partner-applications`; POST `/api/admin/partner-applications/{id}/decision` | Admin queue and decision. |
| GET `/api/users/me`; POST `/api/users` | Current account; admin creates an approved account. |
| GET `/api/users/me/challenges` | Citizen's submitted reports. |
| POST `/api/challenges`; GET `/api/challenges`, `/api/challenges/{id}` | Citizen intake; paginated public browse and role-aware detail. |
| POST `/api/challenges/transcription` | Citizen requests a suggested transcript or manual fallback. |
| GET `/api/challenges/{id}/audio`, `/photo` under the same challenge | Retrieve scoped voice or photo bytes. |
| PUT `/api/challenges/{id}/transcript`, `/audio-publication` under the same challenge | Owner publishes reviewed text or chooses audio visibility. |
| GET and POST `/api/challenges/{id}/publication`; POST `/api/admin/challenges/{id}/publication` | Private history and requests; admin moderation. |

<div class="page-break"></div>

## Appendix A.2 — Workflow, collaboration and operations routes

| Method and path | Owner and purpose |
| --- | --- |
| GET `/api/admin/challenges`, `/{id}/duplicates`, `/{id}/university-matches` under that base | Admin queues, duplicate candidates and ranked universities. |
| POST `/api/admin/challenges/{id}/merge`; PATCH `/api/admin/challenges/{id}/classification` | Admin merges source into retained report or updates the category. |
| POST `/api/challenges/{id}/transitions` | Role- and state-checked lifecycle change. |
| POST `/api/admin/challenges/{id}/assignment`; POST `/api/challenges/{id}/assignment-response` | Admin assigns; university accepts or declines. |
| GET `/api/challenges/{id}/clarifications`; POST `/api/admin/challenges/{id}/clarifications`; POST `/api/challenges/{id}/clarifications/{clarificationId}/reply` | Private history, admin question, citizen reply. |
| GET and POST `/api/challenges/{id}/follow-ups`; POST `/api/challenges/{id}/follow-ups/{followUpId}/review` | Private post-deployment issue and review. |
| GET `/api/government/follow-ups`; POST `/api/challenges/{id}/confirm-fixed` | Government queue; citizen confirms resolution. |
| GET `/api/organizations/{id}/departments`, `/api/university/departments`, `/api/admin/organizations` | Public faculty, university details and admin organization choices. |
| PUT `/api/organizations/me/departments/{department}/faculty`; GET `/api/university/inbox` | University faculty replacement and inbox. |
| POST `/api/challenges/{id}/proposal-draft`, `/project` under the same challenge | University generates a draft or commits a reviewed project. |
| GET and PATCH `/api/projects/{id}`; PUT `/api/projects/{id}/team` | Read or update scoped workspace and team. |
| POST `/api/projects/{id}/milestones`; PATCH `/api/projects/{id}/milestones/{milestoneId}` | University records milestone progress and evidence. |
| GET and POST `/api/projects/{id}/pledges`; GET `/api/industry/pledges` | Inspect or create commitments, and read the acting industry's list. |
| GET `/api/pledges/{id}/entries`; PUT `/api/pledges/{id}/measure`; POST `/api/pledges/{id}/deliveries`, `/deliveries/{delivery}/receipts` under the same pledge | Ledger read, pledge measures, industry delivery and university receipt. |
| GET `/api/sponsor-pilots`; POST `/api/sponsor-pilots/{challengeId}` | Scoped sponsor inbox and negotiation action. |
| GET `/api/industry/projects`, `/api/industry/matched-problems`, `/api/government/projects` | Role-specific project discovery. |
| GET `/api/government/analytics` | Government dashboard. |
| GET `/api/notifications`; PATCH `/api/notifications/{id}/read` | User-scoped notices and read state. |
| GET `/actuator/health`, `/actuator/metrics`, `/actuator/metrics/{name}` | Health accepts anonymous calls; metrics require admin. |
| GET `/swagger-ui.html`, `/v3/api-docs` | Spring OpenAPI interface and generated description. |

<div class="page-break"></div>

## Appendix B — Tracked-file directory

This appendix accounts for **308 files** listed by Git at revision `4415893`. Paths shown within each directory are relative to the prefix below its heading. The runtime chapters explain how these files work together.

### Root tooling and operator scripts

Paths relative to the repository root.

| File | Responsibility |
| --- | --- |
| `.gitignore` | Root ignore patterns for local planning, secrets, generated files and service directories. |
| `README.md` | System overview, setup, PostgreSQL, operator administration, monitoring, troubleshooting and acceptance instructions. |
| `docker-compose.yml` | Defines opt-in PostgreSQL 16 service on loopback port 5433, health check and durable named volume. |
| `scripts/dev-email.sh` | Starts separate H2, Vite and Python SMTP capture for the local email journey. |
| `scripts/e2e.py` | API-only five-role happy-path and AI-outage smoke scenario with analytics comparisons. |
| `scripts/postgres-workflow.sh` | Runs selected PostgreSQL 16 suites with an ephemeral Docker instance and has a paired restore mode. |
| `scripts/rehearse-intake.py` | Runs concurrent staging intake bursts and measures outcomes, latency and moderated backlog. |

<div class="page-break"></div>

### FastAPI implementation and package inputs

Path prefix `ai-service/`.

| File | Responsibility |
| --- | --- |
| `.gitignore` | Excludes local Python environments, build metadata and Python caches. |
| `README.md` | AI API quick start, evaluation commands, pinned local model setup and limitations. |
| `app/__init__.py` | Marks the Python app as a package. |
| `app/local_draft.py` | Pinned local Qwen execution and category-specific method selection for bounded draft prose. |
| `app/local_embeddings.py` | Local Qwen embeddings over a Unix socket with dimension, model and numeric response checks. |
| `app/local_models.py` | Verified ONNX encoder loading, category inference and evaluator model alternatives. |
| `app/local_speech.py` | Validates and decodes bounded audio, loads verified Whisper weights and calculates confidence. |
| `app/main.py` | Creates FastAPI, registers health and capability routes, and maps validation and unavailable errors. |
| `app/schemas.py` | Pydantic API payloads, platform category values and UTF-16-compatible length limits. |
| `app/services.py` | Provider interfaces, deterministic mocks, category urgency rules and configured provider selection. |
| `app/settings.py` | Reads mode, dimensions and local model settings from process environment. |
| `constraints.txt` | Tested distribution versions and Python-version-specific pins for deployment installs. |
| `evaluate.py` | Evaluates classification accuracy, duplicate precision/recall, speech word error rate and draft output. |
| `pyproject.toml` | Python package metadata, version constraints, optional dependencies and pytest discovery. |

<div class="page-break"></div>

### AI tests and evaluation data

Path prefix `ai-service/tests/`.

| File | Responsibility |
| --- | --- |
| `fixtures/audio.csv` | Maps the original three speech clips to text references. |
| `fixtures/audio/acceptance-01.wav` | Synthetic English acceptance recording 01, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/acceptance-02.wav` | Synthetic English acceptance recording 02, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/acceptance-03.wav` | Synthetic English acceptance recording 03, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/acceptance-04.wav` | Synthetic English acceptance recording 04, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/acceptance-05.wav` | Synthetic English acceptance recording 05, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/acceptance-06.wav` | Synthetic English acceptance recording 06, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/acceptance-07.wav` | Synthetic English acceptance recording 07, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/acceptance-08.wav` | Synthetic English acceptance recording 08, paired with its reference in audio_acceptance.csv. |
| `fixtures/audio/clinic.wav` | Original synthetic clinic scenario recording paired with a reference in audio.csv. |
| `fixtures/audio/school.wav` | Original synthetic school scenario recording paired with a reference in audio.csv. |
| `fixtures/audio/water.wav` | Original synthetic water scenario recording paired with a reference in audio.csv. |
| `fixtures/audio_acceptance.csv` | Maps eight synthetic acceptance recordings to expected transcripts. |
| `fixtures/draft_acceptance.json` | Additional proposal review cases for the constrained draft provider. |
| `fixtures/draft_cases.json` | Original mock proposal challenge, university and expertise examples. |
| `fixtures/reports.csv` | Original synthetic categories and matched incident pairs. |
| `fixtures/reports_acceptance.csv` | Separate synthetic classification and duplicate acceptance dataset. |
| `fixtures/reports_classifier_check.csv` | Curated check for final local category behavior. |

<div class="page-break"></div>

### AI tests and evaluation data continued

Path prefix `ai-service/tests/`.

| File | Responsibility |
| --- | --- |
| `fixtures/reports_duplicate_check.csv` | Additional pair data used to judge duplicate separation. |
| `fixtures/reports_duplicate_holdout.csv` | Held-out examples for duplicate model evaluation. |
| `fixtures/reports_holdout.csv` | Separately authored reports with category labels and incident-pair IDs. |
| `test_api.py` | Tests HTTP contracts, validation, mocks and opt-in provider behavior using test doubles. |
| `test_evaluation.py` | Tests evaluation thresholds, vector compatibility, fixture integrity and word edit counts. |
| `test_local_speech.py` | Tests bad audio and duration limits when optional PyAV is installed. |

<div class="page-break"></div>

### Spring build and production operator

Path prefix `core-platform/`.

| File | Responsibility |
| --- | --- |
| `pom.xml` | Spring Boot parent, JDK 21 toolchain, backend dependencies and executable JAR build. |
| `src/main/java/in/sih/operator/ProductionOnboarding.java` | Non-web operator entry point for admin bootstrap, organizations, deactivation and assisted email linking. |

<div class="page-break"></div>

### Spring runtime source

Path prefix `core-platform/src/main/java/in/sih/platform/`.

| File | Responsibility |
| --- | --- |
| `PlatformApplication.java` | Spring application bootstrap, scheduling and shared clock wiring. |
| `ai/AiClient.java` | Java contract and typed records for classification, embedding, speech and proposal calls. |
| `ai/ChallengeEnrichment.java` | Applies classification and embedding results and triggers manual moderation when needed. |
| `ai/HttpAiClient.java` | Implements FastAPI HTTP calls, payload conversion, validation, timeout and metrics. |
| `analytics/AnalyticsController.java` | Serves the authenticated Government dashboard. |
| `analytics/AnalyticsService.java` | Aggregates report, commitment and event projections into dashboard counts and durations. |
| `auth/AccountOtp.java` | Persistent per-account phone code digest, expiry, attempt and resend state. |
| `auth/AccountOtpRepository.java` | Reads and locks phone code rows shared by application instances. |
| `auth/AuthConfig.java` | Configures HS256 JWT signing and validation, current user state and credential-version checks. |
| `auth/AuthController.java` | Phone registration and request/verify endpoints. |
| `auth/AuthService.java` | Creates and resolves phone users, validates sign-in and issues bearer sessions. |
| `auth/EmailAuthController.java` | Email registration, activation, reset, login verification, resend and linking endpoints. |
| `auth/EmailChallenge.java` | Stores purpose-specific email credential challenge metadata and digest. |
| `auth/EmailChallengeRepository.java` | Queries, locks and deletes email challenge state. |
| `auth/EmailIdentityService.java` | Email credentials, PBKDF2 passwords, one-time codes, enrollment and password reset. |
| `auth/EmailMail.java` | Builds activation/reset links and sends mail via configured SMTP and quota rules. |
| `auth/IdentityBucket.java` | Persistent rate-limit key, window and usage count for identity operations. |
| `auth/IdentityCleanup.java` | Scheduled cleanup of expired email and identity-limit records. |

<div class="page-break"></div>

### Spring runtime source continued

Path prefix `core-platform/src/main/java/in/sih/platform/`.

| File | Responsibility |
| --- | --- |
| `auth/IdentityLimit.java` | Database-backed rate and quota decisions for email identity flows. |
| `auth/IdentitySecrets.java` | Keyed derivation and opaque token/code helpers for email identity. |
| `auth/MockOtpDelivery.java` | Development OTP adapter that writes synthetic codes to the log. |
| `auth/OtpDelivery.java` | Phone OTP delivery interface shared by development, production and test adapters. |
| `auth/OtpService.java` | Issues hashed phone codes and verifies attempts, expiry and resend state transactionally. |
| `auth/UnavailableOtpDelivery.java` | Production fallback when institution-owned phone delivery is unavailable. |
| `challenge/AssignmentResponse.java` | Vocabulary for assignment acceptance, decline and pending responses. |
| `challenge/Category.java` | Controlled civic problem categories shared with the AI service. |
| `challenge/Challenge.java` | Report entity, ownership, assignment, duplicate links and media visibility behavior. |
| `challenge/ChallengeController.java` | JSON and multipart intake, list/detail, attachments, reviewed transcript and workflow actions. |
| `challenge/ChallengeFollowUp.java` | Private post-deployment issue and government review record. |
| `challenge/ChallengeFollowUpController.java` | Citizen issue submission, government queue and review, plus private history. |
| `challenge/ChallengeFollowUpRepository.java` | Follow-up lookup, paging, pending queue and replay queries. |
| `challenge/ChallengeFollowUpService.java` | Checks follow-up ownership and workflow state, supports retries and persists reviews. |
| `challenge/ChallengeInput.java` | Intake fields and shared input constraints. |
| `challenge/ChallengeRepository.java` | Challenge filters, grouped reads, nearby candidates and row-lock queries. |
| `challenge/ChallengeService.java` | Report intake, actor resolution, visibility, projections and media/transcript handling. |
| `challenge/ChallengeStatus.java` | Complete challenge lifecycle states. |

<div class="page-break"></div>

### Spring runtime source continued

Path prefix `core-platform/src/main/java/in/sih/platform/`.

| File | Responsibility |
| --- | --- |
| `challenge/Clarification.java` | Private admin question and citizen reply record. |
| `challenge/ClarificationController.java` | Private history, administrator question and authorized citizen response routes. |
| `challenge/ClarificationRepository.java` | Queries private history and outstanding clarification. |
| `challenge/ClarificationService.java` | Serializes question/reply decisions, validates roles and creates notifications. |
| `challenge/LocalAttachmentStorage.java` | Private file-root validation, bounded media intake, byte-signature checks and rollback cleanup. |
| `challenge/PublicationController.java` | Owner consent, private submission/history and admin publication decision API. |
| `challenge/PublicationEntry.java` | Publication request and moderation decision record with times and reviewers. |
| `challenge/PublicationEntryRepository.java` | Publication history and active-request lookup. |
| `challenge/PublicationService.java` | Enforces media/visibility policy and serializes moderation with owner updates. |
| `config/ApiErrors.java` | Common security-layer error response representation and serialization. |
| `config/ApiExceptionHandler.java` | Maps expected API errors and correlates unexpected failures with request IDs. |
| `config/BaseEntity.java` | Shared persistent ID and creation time. |
| `config/DevDataSeeder.java` | Loads development-only fictional users, organizations, faculty, challenges and projects. |
| `config/FrontendConfig.java` | Configures cross-origin access, structured CORS rejections and OpenAPI bearer documentation. |
| `config/ListOrder.java` | Shared list ordering parser and stable sorting utility. |
| `config/MutableEntity.java` | Adds update timestamps for mutable rows. |
| `config/OperationalMetrics.java` | Standard Micrometer names and observation helpers for backend operations. |
| `config/SecurityConfig.java` | JWT security filters, role claims, public route exceptions, CORS and method security. |

<div class="page-break"></div>

### Spring runtime source continued

Path prefix `core-platform/src/main/java/in/sih/platform/`.

| File | Responsibility |
| --- | --- |
| `matching/AdminMatchingController.java` | Queues and admin duplicate, classification and matching endpoints. |
| `matching/AssignmentDeadlineJob.java` | Flags overdue pending assignments and notifies relevant roles. |
| `matching/AssignmentRecord.java` | One assignment's organization and response history. |
| `matching/AssignmentRecordRepository.java` | Assignment history and acceptance-rate projections. |
| `matching/CosineSimilarityService.java` | Numerical cosine implementation for compatible vectors. |
| `matching/DuplicateService.java` | Geo-semantic suggestions and transactional report merge. |
| `matching/GeoService.java` | Distance calculation contract. |
| `matching/HaversineGeoService.java` | Earth-surface distance calculation in kilometers. |
| `matching/MatchingService.java` | Ranks faculty and universities using vectors, workload, expertise, distance and history. |
| `matching/ModerationQueue.java` | Defines shared moderation eligibility for admin reads and backlog metrics. |
| `matching/SimilarityService.java` | Vector similarity interface. |
| `matching/VectorSupport.java` | Reads and compares compatible stored challenge embeddings safely. |
| `notification/Notification.java` | User-targeted notification record and read state. |
| `notification/NotificationController.java` | Logged-in notification list and mark-as-read endpoint. |
| `notification/NotificationRepository.java` | Paged and owner-scoped notification access. |
| `notification/NotificationService.java` | Creates in-app notices within workflow, pilot, follow-up and publication operations. |
| `organization/Organization.java` | Institution entity, type, profile and coordinates. |
| `organization/OrganizationRepository.java` | Organization queries for rosters, provisioning and type-scoped choices. |

<div class="page-break"></div>

### Spring runtime source continued

Path prefix `core-platform/src/main/java/in/sih/platform/`.

| File | Responsibility |
| --- | --- |
| `organization/OrganizationType.java` | University, Industry and Government institution types. |
| `pledge/FulfillmentController.java` | Project commitments, pledge ledger, measurement, delivery and receipt routes. |
| `pledge/FulfillmentService.java` | Pledge totals, installment limits, scoped replay and ledger writes. |
| `pledge/Pledge.java` | Industry support commitment, project, amount/currency and optional measure. |
| `pledge/PledgeEntry.java` | Delivered increments and receipts with replay identity and actor metadata. |
| `pledge/PledgeEntryRepository.java` | Ledger lookups, replay and grouped delivery/receipt sums. |
| `pledge/PledgeRepository.java` | Project/industry pledge reads, scoped key lookup and support projections. |
| `pledge/SupportType.java` | Supported funding and non-funding commitment types. |
| `project/CollaborationController.java` | Proposal, project, team, milestone, pledge and discovery endpoints. |
| `project/CollaborationService.java` | Creates and scopes projects, teams, milestones and commitments with lifecycle updates. |
| `project/Milestone.java` | Project progress record and prototype outcome evidence. |
| `project/MilestoneRepository.java` | Project-scoped milestone queries and batched reads. |
| `project/MilestoneStatus.java` | Controlled milestone status values. |
| `project/Project.java` | University project and proposal, team linkage, impact and reader policy. |
| `project/ProjectRepository.java` | Project detail, challenge-to-project and scoped discovery queries. |
| `project/SponsorPilot.java` | Pilot agreement entity, approval stages and nested decision model. |
| `project/SponsorPilotController.java` | Scoped pilot inbox and action entry point. |
| `project/SponsorPilotService.java` | Negotiates and checks invitation, estimate, offer, release and sponsor confirmation. |

<div class="page-break"></div>

### Spring runtime source continued

Path prefix `core-platform/src/main/java/in/sih/platform/`.

| File | Responsibility |
| --- | --- |
| `project/Team.java` | Project delivery team identity. |
| `project/TeamMember.java` | Membership of a faculty profile in a project team. |
| `project/TeamMemberRepository.java` | Queries and manages team-member records. |
| `project/TeamRepository.java` | Persists and locates project teams. |
| `project/TeamRole.java` | Defines available team-member roles. |
| `user/CurrentUserController.java` | Reads the authenticated account profile. |
| `user/FacultyProfile.java` | University faculty metadata, expertise tags and contact fields. |
| `user/FacultyProfileRepository.java` | Searches faculty by organization or department and loads matching profiles. |
| `user/PartnerApplication.java` | Submitted affiliation, approval/rejection and restricted status reference data. |
| `user/PartnerApplicationController.java` | Public application/status and admin review/decision endpoints. |
| `user/PartnerApplicationRepository.java` | Pending and reviewed application lookups, queues and locking. |
| `user/PartnerApplicationService.java` | Application validation, rate controls, affiliate approval and activation outcome. |
| `user/PlannedApiController.java` | Active auxiliary endpoints for transcription, rosters, organization lookup, inbox and provisioning. |
| `user/PlannedApiService.java` | Implements scoped rosters, provisioning, inbox, own reports and transcription fallback. |
| `user/Role.java` | Platform account role enum. |
| `user/User.java` | Account identity, role, organization, active state and credential metadata. |
| `user/UserRepository.java` | User lookup, existence queries and locking for authentication and enrollment. |
| `web/PageController.java` | Maps Spring browser routes to the legacy static HTML shell files. |

<div class="page-break"></div>

### Spring runtime source continued

Path prefix `core-platform/src/main/java/in/sih/platform/`.

| File | Responsibility |
| --- | --- |
| `workflow/ChallengeEvent.java` | Immutable lifecycle snapshot with state, actor and optional reason. |
| `workflow/ChallengeEventRepository.java` | Timeline reads and stage-duration aggregation. |
| `workflow/NextAction.java` | Derives current responsible role, action guidance and deadline for the UI. |
| `workflow/TransitionPolicy.java` | Complete state-edge and actor-role allowlist. |
| `workflow/WorkflowService.java` | Locks challenge rows, checks evidence and records state, history and notices. |

<div class="page-break"></div>

### Spring configuration, migrations and legacy page shells

Path prefix `core-platform/src/main/resources/`.

| File | Responsibility |
| --- | --- |
| `application-dev.yml` | In-memory H2 datasource and faster development resend defaults. |
| `application-prod.yml` | PostgreSQL settings, mandatory signing secret and persistent upload directory. |
| `application.yml` | Shared mail, Flyway, JPA, ports, storage, security and matching defaults. |
| `db/migration/V10__published_transcript.sql` | Adds reviewed published transcript text. |
| `db/migration/V11__ordinary_pledge_retry.sql` | Adds nullable historical-compatible scoped submission keys for pledges. |
| `db/migration/V12__challenge_publication.sql` | Adds private-by-default legacy audio, publication flags and moderation history. |
| `db/migration/V13__email_credentials.sql` | Adds email credentials, identity challenge tokens and durable rate limits. |
| `db/migration/V14__partner_application.sql` | Adds partner application, affiliation and approval processing state. |
| `db/migration/V1__initial_schema.sql` | Creates the original relational schema, constraints and domain foreign keys. |
| `db/migration/V2__challenge_intake.sql` | Adds district, affected count, media paths and citizen confirmation to challenges. |
| `db/migration/V3__matching.sql` | Tracks duplicate and reassignment flags and creates assignment history. |
| `db/migration/V4__matching_reads.sql` | Adds read indexes for matching, workflows, milestones and project listing. |
| `db/migration/V5__account_otp.sql` | Creates per-account phone OTP storage. |
| `db/migration/V6__challenge_clarification.sql` | Adds restricted clarification question-and-reply history. |
| `db/migration/V7__sponsor_pilot.sql` | Adds sponsor-pilot agreement and decision history plus challenge linkage. |
| `db/migration/V8__pledge_fulfillment.sql` | Adds measurement columns and the pledge delivery/receipt ledger. |
| `db/migration/V9__challenge_follow_up.sql` | Adds citizen issues and government review records with pending/list indexes. |
| `static/pages/allocation.html` | Legacy Spring HTML shell for administrator allocation. |

<div class="page-break"></div>

### Spring configuration, migrations and legacy page shells continued

Path prefix `core-platform/src/main/resources/`.

| File | Responsibility |
| --- | --- |
| `static/pages/challenge.html` | Legacy Spring HTML shell for challenge detail. |
| `static/pages/departments.html` | Legacy Spring HTML shell for university department directory. |
| `static/pages/explore.html` | Legacy Spring HTML shell for public explorer. |
| `static/pages/government.html` | Legacy Spring HTML shell for government overview. |
| `static/pages/inbox.html` | Legacy Spring HTML shell for university inbox and assignment. |
| `static/pages/industry.html` | Legacy Spring HTML shell for industry overview. |
| `static/pages/landing.html` | Legacy Spring HTML shell for public landing. |
| `static/pages/login.html` | Legacy Spring HTML shell for sign-in. |
| `static/pages/my-challenges.html` | Legacy Spring HTML shell for citizen report list. |
| `static/pages/project.html` | Legacy Spring HTML shell for project workspace. |
| `static/pages/submit.html` | Legacy Spring HTML shell for citizen submission. |
| `static/pages/validation.html` | Legacy Spring HTML shell for administrator validation. |

<div class="page-break"></div>

### Spring and PostgreSQL test suites

Path prefix `core-platform/src/test/java/in/sih/`.

| File | Responsibility |
| --- | --- |
| `operator/ProductionOnboardingIT.java` | Exercises first and replacement administrators, organizations, login and deactivation on PostgreSQL. |
| `platform/SkeletonIntegrationTest.java` | Core smoke check for initialized application, development data and API basics. |
| `platform/ai/AiMatchingIntegrationTest.java` | Spring intake and matching against local test HTTP provider responses. |
| `platform/ai/ProposalHttpTest.java` | Verifies the Java draft client payload, response and failure contract. |
| `platform/ai/TranscriptionHttpTest.java` | Verifies the Java speech client payload and outage handling. |
| `platform/analytics/AnalyticsServiceTest.java` | Tests government counts, historical duration metrics and grouped query behavior. |
| `platform/auth/AuthIntegrationTest.java` | Phone registration, OTP, bearer security and authorization integration. |
| `platform/auth/EmailIdentityIntegrationTest.java` | Email lifecycle, partner approval and security using captured messages. |
| `platform/auth/EmailIdentityMigrationTest.java` | Verifies schema upgrade compatibility for existing account records. |
| `platform/auth/EmailIdentityPostgresIT.java` | Runs email identity concurrency and persistence checks against PostgreSQL. |
| `platform/auth/OtpAndStorageIT.java` | Two-instance phone OTP durability and restart readability of attachments. |
| `platform/challenge/ChallengeFollowUpIntegrationTest.java` | Validates ownership and post-deployment issue/review behavior on the default test database. |
| `platform/challenge/ChallengeFollowUpPostgresIT.java` | Tests follow-up migrations, concurrency, rollback and persisted private history. |
| `platform/challenge/ClarificationIntegrationTest.java` | Tests private questions, replies, ownership and coordination with moderation. |
| `platform/challenge/ClarificationMigrationFixture.java` | Builds and probes the pre-clarification schema upgrade case. |
| `platform/challenge/ClarificationPostgresIT.java` | Runs private clarification upgrade, race and reopen cases against PostgreSQL. |
| `platform/challenge/FollowUpMigrationFixture.java` | Prepares legacy report data for the follow-up migration. |
| `platform/challenge/PublicationPostgresIT.java` | Checks legacy media privacy, moderation races and durable publication rules. |

<div class="page-break"></div>

### Spring and PostgreSQL test suites continued

Path prefix `core-platform/src/test/java/in/sih/`.

| File | Responsibility |
| --- | --- |
| `platform/config/ApiExceptionHandlerTest.java` | Exercises validation and exception response diagnostics. |
| `platform/matching/MatchingPerformanceTest.java` | Asserts query, entity and AI work counts for matching and reads. |
| `platform/matching/MatchingServicesTest.java` | Unit checks for similarity, geography, vector and matching behavior. |
| `platform/matching/MatchingTestDatabase.java` | Injects the guarded disposable PostgreSQL connection for matching suites. |
| `platform/project/CollaborationIntegrationTest.java` | Tests scoped projects, proposal, team, milestones, pledges and discovery. |
| `platform/project/FulfillmentIntegrationTest.java` | Tests ledger totals, legacy upgrade, retry scope and concurrent support operations. |
| `platform/project/PlannedApiIntegrationTest.java` | Tests roster, organization, inbox, provisioning and transcription contracts. |
| `platform/project/SponsorPilotIntegrationTest.java` | Validates sponsor agreement actions, scope and state coordination. |
| `platform/web/PageControllerTest.java` | Checks legacy HTML route forwarding and role guards. |
| `platform/workflow/NextActionTest.java` | Tests lifecycle and sponsor guidance text, role and deadlines. |
| `platform/workflow/PostgresWorkflowIT.java` | Runs full workflow, concurrency, rollback and reopen tests against PostgreSQL. |
| `platform/workflow/TransitionPolicyTest.java` | Enumerates allowed edges, disallowed states and forbidden roles. |
| `platform/workflow/WorkflowIntegrationTest.java` | Tests Spring workflow routes and persisted evidence/history. |
| `platform/workflow/WorkflowServiceTest.java` | Tests service-level transitions and required state or evidence. |

<div class="page-break"></div>

### Frontend tooling and end-to-end specs

Path prefix `frontend/`.

| File | Responsibility |
| --- | --- |
| `.env.example` | Example public API origin and email toggle for the frontend build. |
| `.gitignore` | Excludes build output, local env overrides and dependencies. |
| `README.md` | Route contracts, role-specific functionality, browser commands and fixture coverage. |
| `e2e/admin-layout.spec.ts` | Mocked desktop/mobile admin review, merge, publication and allocation interaction. |
| `e2e/citizen-layout.spec.ts` | Mocked responsive intake, map errors, media consent and private replies. |
| `e2e/clarification.spec.ts` | Live admin question and citizen reply journey. |
| `e2e/email-onboarding.spec.ts` | Live citizen activation and partner approval using a captured SMTP log. |
| `e2e/fallback.spec.ts` | Live AI outage scenario validating submission and moderation fallback. |
| `e2e/gumla.spec.ts` | Live Gumla duplicate-to-pilot journey plus private photo and merge coverage. |
| `e2e/helpers.ts` | Browser sign-in helper that waits for a fresh code in the dev log. |
| `e2e/permissions.spec.ts` | Live login return, denied navigation, anonymous redirect and wrong-code feedback. |
| `e2e/public-layout.spec.ts` | Mocked public discovery, recovery, keyboard flow and role navigation. |
| `e2e/sponsor-pilot.spec.ts` | Live sponsor-backed project, fulfillment, deployment and citizen follow-up. |
| `e2e/support-layout.spec.ts` | Mocked industry fulfillment, university receipt and government review at two widths. |
| `e2e/university-layout.spec.ts` | Mocked responsive assignment, draft, project workspace and receipt controls. |
| `e2e/voice-note.spec.ts` | Live media consent, playback, publication and withdrawal. |
| `eslint.config.js` | ESLint rules for TypeScript, hooks and React refresh. |
| `index.html` | Vite HTML bootstrap document and app mount target. |

<div class="page-break"></div>

### Frontend tooling and end-to-end specs continued

Path prefix `frontend/`.

| File | Responsibility |
| --- | --- |
| `package-lock.json` | Resolved npm dependency graph and integrity metadata. |
| `package.json` | Frontend dependency ranges and build, lint, test and browser scripts. |
| `playwright.config.ts` | Chromium test configuration, base URL, timeouts and retained failure artifacts. |
| `public/favicon.svg` | Browser tab icon asset. |
| `public/icons.svg` | Tracked SVG sprite resource for frontend icon artwork. |
| `tsconfig.app.json` | TypeScript application and frontend source settings. |
| `tsconfig.json` | Project reference entry point for application and Node tool configuration. |
| `tsconfig.node.json` | TypeScript options for Vite and other Node-run configuration. |
| `vite.config.ts` | React Vite plugin and frontend build/dev configuration. |
| `vitest.config.ts` | Vitest environment, resolution and suite setup. |

<div class="page-break"></div>

### React source and unit tests

Path prefix `frontend/src/`.

| File | Responsibility |
| --- | --- |
| `App.css` | Application-level layout and component styling. |
| `App.tsx` | Router, layout, navigation and primary route composition. |
| `ChallengeDescription.tsx` | Renders the report text, published transcript and scoped audio playback. |
| `ChallengeDetail.tsx` | Fetches report detail and combines role actions, media and lifecycle panels. |
| `ChallengeFollowUps.test.tsx` | Checks private follow-up rendering, submission, review and retry scenarios. |
| `ChallengeFollowUps.tsx` | Renders private citizen and government post-deployment controls. |
| `ClarificationPanel.test.tsx` | Tests role-specific questions, replies and errors. |
| `ClarificationPanel.tsx` | Private clarification creation, reply and history interface. |
| `DuplicateReview.tsx` | Compares candidate and retained reports, then collects an admin merge decision. |
| `EmailLogin.tsx` | Email registration/sign-in, activation, reset and code entry screens. |
| `LocationPicker.tsx` | Leaflet location controls with geolocation and direct coordinate input. |
| `Login.test.tsx` | Tests sign-in forms, error states and return navigation. |
| `Login.tsx` | Phone code sign-in and registration with optional email entry points. |
| `NextAction.tsx` | Presents server-computed role, next step and deadline. |
| `OrganizationPicker.tsx` | Selects an institution from a paged type-scoped list. |
| `PartnerApplications.tsx` | Applicant status, application submission and admin review interfaces. |
| `PledgeForm.tsx` | Collects funding or non-funding commitment and manages submission identity. |
| `PledgeFulfillment.test.tsx` | Tests measurement, delivery, receipt, retries and refresh recovery. |

<div class="page-break"></div>

### React source and unit tests continued

Path prefix `frontend/src/`.

| File | Responsibility |
| --- | --- |
| `PledgeFulfillment.tsx` | Renders pledge accounting and authorized delivery/receipt forms. |
| `ProposalEditor.tsx` | University draft generation, review, discard and project save. |
| `PublicationPanel.tsx` | Citizen publication requests/consent and admin decision history. |
| `SortSelect.tsx` | Reusable selector for list order. |
| `SponsorPilots.test.tsx` | Tests role-specific pilot negotiation controls and actions. |
| `SponsorPilots.tsx` | Role-scoped sponsor inbox, estimates, offers and decisions. |
| `SubmitChallenge.tsx` | Citizen intake form, attachments, location, validation and success state. |
| `TranscriptEditor.tsx` | Editable reviewed transcript with optimistic conflict handling. |
| `VoiceNote.tsx` | Audio capture/upload, duration checks, preview, consent and transcription request controls. |
| `admin-pages.test.tsx` | Checks admin moderation and allocation interactions with API stubs. |
| `admin-pages.tsx` | Moderation, allocation, overdue and publication queues, plus account provisioning. |
| `api.ts` | HTTP client, typed endpoints, bearer headers, error translation and media functions. |
| `assets/hero.png` | Raster artwork stored as a bundled frontend asset. |
| `assets/react.svg` | React logo asset retained in the source tree. |
| `assets/vite.svg` | Vite logo asset retained in the source tree. |
| `auth-context.ts` | Defines the React auth context and consumer hook. |
| `auth.tsx` | Provides current account, sign-in and logout state through context. |
| `challenge-options.ts` | Shared categories, labels and challenge option data. |

<div class="page-break"></div>

### React source and unit tests continued

Path prefix `frontend/src/`.

| File | Responsibility |
| --- | --- |
| `challenge-validation.ts` | Frontend field validation and text/media size checks for intake. |
| `citizen-pages.test.tsx` | Covers intake, own reports and citizen-specific states. |
| `citizen-pages.tsx` | Own challenge list and shared notifications view. |
| `components.tsx` | Common loading status and error display components. |
| `explorer-filters.ts` | Parses and serializes explorer filters, URL state and ordering. |
| `foundation.test.tsx` | Core API, session, guard and shared frontend behavior checks. |
| `government-pages.tsx` | Renders project oversight, analytics, charts, table data and follow-up review. |
| `index.css` | Global style defaults and application root layout. |
| `industry-government-pages.test.tsx` | Exercises industry discovery/pledges and government dashboard and follow-up behavior. |
| `industry-pages.tsx` | Industry dashboard with matching projects, recorded commitments and sponsor inbox. |
| `list-order.ts` | Frontend types and values for stable list ordering. |
| `main.tsx` | Creates the React root and loads global styles. |
| `page-routes.ts` | Core route catalogue with labels and role metadata. |
| `portal.css` | Responsive shared portal styling across public and protected views. |
| `public-pages.test.tsx` | Tests landing, explorer filtering/paging and public result behavior. |
| `public-pages.tsx` | Landing, explorer and public challenge result list. |
| `routes.tsx` | RoleGuard for protected routes and denied access. |
| `session.ts` | Session storage helpers, token expiry and active-session change notification. |

<div class="page-break"></div>

### React source and unit tests continued

Path prefix `frontend/src/`.

| File | Responsibility |
| --- | --- |
| `test-setup.ts` | Vitest browser and assertion setup. |
| `types.ts` | Frontend types for API payloads, roles, report states and results. |
| `university-pages.test.tsx` | Checks invitation, faculty, project and university action views. |
| `university-pages.tsx` | University inbox and department profile, plus role-aware project workspace. |

<div class="page-break"></div>

## Appendix C — Sources and evidence boundaries

- **System behavior.** Root `README.md`, `frontend/README.md`, `ai-service/README.md`, the tracked implementation and project manifests at commit `4415893`.
- **Schema and deployment.** `core-platform/src/main/resources/application*.yml`, `db/migration/`, `docker-compose.yml`, `ProductionOnboarding.java` and `scripts/postgres-workflow.sh`.
- **Verification.** Fresh command results reported in Section 19, with per-suite responsibilities in Appendix B. Hard-coded credentials in test fixtures are disposable. Live run logs and temporary cluster files are intentionally excluded from the deliverables.
- **TLS connection verification.** The driver's configuration guide explains certificate trust and the host-name check used by `verify-full`. [pgJDBC SSL reference](https://jdbc.postgresql.org/documentation/ssl/)
- **Native logical backup tools.** These manuals describe archive format, restore behavior and per-database backup scope. [PostgreSQL pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html) · [PostgreSQL pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html)
- **Migration integrity.** The Flyway reference explains version and checksum validation against migration files. [Redgate Flyway Validate](https://documentation.red-gate.com/flyway/reference/commands/validate)

A complete cross-ecosystem dependency advisory scan and a real production cutover were outside this review. The report describes the version-controlled system and the local tests that could be reproduced. Production acceptance still depends on an institution's deployment, credentials, delivery services, representative workload and real-user privacy and accessibility checks.
