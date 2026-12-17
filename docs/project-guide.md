# SIH26043 project guide

Start with a single citizen report. The code calls it a **challenge**. After a university accepts an assignment and creates a proposal, a **project** holds the work to solve it. A **pledge** records promised support. Deliveries and receipts show how much actually arrived.

[Walk through a report](#follow-one-report) · [Find a feature](#where-to-make-a-change) · [Root and scripts](#root-and-scripts) · [Frontend](#frontend) · [Java backend](#java-backend) · [Database and configuration](#database-and-configuration) · [AI service](#ai-service) · [Tests](#tests) · [Local files](#local-files)

## How the pieces connect

```text
Browser running React (frontend/)
   │ HTTP requests to /api/…
   ▼
Spring Boot (core-platform/)
   ├── AI client ──────────► FastAPI (ai-service/)
   │                          ├── classification and embeddings
   │                          └── speech and proposal drafts
   ├── JPA repositories ───► H2 in development or PostgreSQL in production
   └── attachment storage ─► private files on disk
```

The browser talks to Spring. Spring decides what each person may see or change, calls Python when it needs AI, and saves the result. You can still submit a report during an AI outage. Spring marks it for manual review.

The three starting points are [main.tsx](../frontend/src/main.tsx) for the browser, [PlatformApplication.java](../core-platform/src/main/java/in/sih/platform/PlatformApplication.java) for Spring and [main.py](../ai-service/app/main.py) for FastAPI. The [local setup instructions](../README.md#run-locally) show how to start each process.

**First reading order**

1. Open [index.html](../frontend/index.html), then [main.tsx](../frontend/src/main.tsx) and [App.tsx](../frontend/src/App.tsx) to see how the first screen appears.
2. Open [SubmitChallenge.tsx](../frontend/src/SubmitChallenge.tsx) and find `api.submitChallenge`. Follow that name into [api.ts](../frontend/src/api.ts) to see the HTTP request.
3. In [ChallengeController.java](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeController.java), look for `/api/challenges`. Follow the call to `submit` in [ChallengeService.java](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeService.java).
4. Read [TransitionPolicy.java](../core-platform/src/main/java/in/sih/platform/workflow/TransitionPolicy.java) for the allowed paths and [WorkflowService.java](../core-platform/src/main/java/in/sih/platform/workflow/WorkflowService.java) for the checks and writes behind each action.
5. Read [gumla.spec.ts](../frontend/e2e/gumla.spec.ts) for a runnable example that signs in as each role and checks what the citizen sees at the end.

## Follow one report

The Ranchi test used two reports of failed streetlights near a bus stop. This walkthrough uses that example to explain the code. The permanent five-role browser test uses a borewell in Gumla.

| What the person does | What happens in the code |
| --- | --- |
| The citizen records the problem. | `SubmitChallenge.tsx` can send audio to `/api/challenges/transcription`. `PlannedApiService.transcribe` calls Python’s `/transcribe`. The citizen can edit the text. Sharing the recording and publishing a transcript are separate choices. |
| They submit the form. | `POST /api/challenges` reaches `ChallengeService.submit`. It checks the input, reads media, asks `ChallengeEnrichment` for a category and an embedding, then stores the files and report, checks for duplicates and records the submission. |
| An admin compares the two reports. | `DuplicateReview.tsx` requests candidates through `AdminMatchingController`. `DuplicateService` checks distance and text similarity. In this run the UI showed 98% similarity and 111 metres. The admin kept one original with 27 + 13 = 40 affected people. |
| The citizen opens the merged copy. | `PlannedApiService.own` supplies the merged flag. `ChallengeService.detail` returns the original ID only when the viewer can access it. The copy can show **Merged** without revealing a private original. |
| The admin asks for details, validates the report and assigns it. | `ClarificationService` stores the private question and reply. `MatchingService.rank` recommends universities. `WorkflowService.assign` records the admin’s selection. |
| The university accepts and creates a project. | `university-pages.tsx` and `ProposalEditor.tsx` handle acceptance, draft review and project creation. `CollaborationService` saves the proposal, team and milestones. |
| Industry promises ₹36,000. | `PledgeForm.tsx` submits the commitment. `PledgeFulfillment.tsx` and `FulfillmentService` track the sponsor’s delivery and the university’s receipt separately. |
| The university records a prototype and government reviews the work. | The backend checks the required evidence. Government records the pilot, deployment and impact. `ChallengeEventRepository` supplies the ordered history. |
| The citizen opens a notification and confirms the repair. | `NotificationService` creates the notice. `citizen-pages.tsx` links to `ChallengeDetail.tsx`. The confirmation endpoint stores `fixedConfirmedAt` and adds a timeline entry. |
| A lamp starts flickering again. | `ChallengeFollowUps.tsx` sends a private issue to government. Its review returns to the citizen through another notification. The previous confirmation stays in the history. |

The main lifecycle is

```text
SUBMITTED → VALIDATED → CATEGORIZED → ASSIGNED → PROPOSAL_CREATED
          → INDUSTRY_CONNECTED → PROTOTYPE → PILOT → DEPLOYED → IMPACT_EVALUATED
```

Rejection, decline and recall have separate paths. A university’s acceptance, a merge and a citizen’s confirmation are tracked separately from the main status. A citizen can confirm once the report is deployed, even before impact evaluation.

## Where to make a change

| Goal | Start here | Check alongside it |
| --- | --- | --- |
| Change colors, spacing or mobile layout | [portal.css](../frontend/src/portal.css) | The role’s page component and its layout test |
| Add a screen or change who sees it | [App.tsx](../frontend/src/App.tsx), [page-routes.ts](../frontend/src/page-routes.ts) | [RoleGuard](../frontend/src/routes.tsx), backend permissions and service checks |
| Add a citizen form field | [SubmitChallenge.tsx](../frontend/src/SubmitChallenge.tsx), [challenge-validation.ts](../frontend/src/challenge-validation.ts) | [types.ts](../frontend/src/types.ts), [ChallengeInput.java](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeInput.java), entity, service and a new migration if saved |
| Change duplicate scoring | [DuplicateService.java](../core-platform/src/main/java/in/sih/platform/matching/DuplicateService.java) | [application.yml](../core-platform/src/main/resources/application.yml), [DuplicateReview.tsx](../frontend/src/DuplicateReview.tsx) and matching tests |
| Change university recommendations | [MatchingService.java](../core-platform/src/main/java/in/sih/platform/matching/MatchingService.java) | Faculty expertise, workload, location and previous assignment responses |
| Replace a model | [settings.py](../ai-service/app/settings.py), [services.py](../ai-service/app/services.py) | Provider implementation, [schemas.py](../ai-service/app/schemas.py), Java client and evaluation fixtures |
| Change what happens after an action | [WorkflowService.java](../core-platform/src/main/java/in/sih/platform/workflow/WorkflowService.java) | Transition policy, next-action guidance, events, notifications and role tests |
| Debug a missing citizen update | [NotificationService.java](../core-platform/src/main/java/in/sih/platform/notification/NotificationService.java) | [citizen-pages.tsx](../frontend/src/citizen-pages.tsx), [ChallengeDetail.tsx](../frontend/src/ChallengeDetail.tsx) and the report timeline |

**Two different scores.** Duplicate review asks whether two reports refer to the same incident. With the current defaults, candidates must be within 10 km and score at least 0.85. When either report lacks a real embedding, the code checks matching words. If both have real vectors from incompatible models, the comparison is skipped. The admin decides whether to merge.

University ranking asks who could solve the problem. Its weights are 50% embedding similarity, 20% category expertise, 15% proximity, 10% capacity and 5% past acceptance. The ranking can still use the other factors when embeddings are unavailable.

## Reading the file index

Each table groups files by folder or task. Click a filename to open it. The index covers the application, scripts, notes, configuration, migrations, tests and sample data in this checkout. Machine-specific settings and generated files are grouped [at the end](#local-files).

| File pattern | Meaning in this project |
| --- | --- |
| `.tsx` and `.ts` | TypeScript. Files containing React markup use the TSX extension. |
| `*Controller.java` | Receives HTTP requests and passes them to the application. |
| `*Service.java` | Performs a task or applies business rules. |
| `*Repository.java` | Provides database queries and persistence operations through Spring Data. |
| `Challenge.java`, `Project.java` and similar entities | Describe records stored in database tables. |
| `V<number>__*.sql` | A numbered Flyway database change. |
| `.test.tsx`, `.spec.ts`, `*Test.java`, `*IT.java`, `test_*.py` | Frontend tests, browser scenarios, Java tests, integration suites and Python tests. |

## Root and scripts

The [main README](../README.md) covers installation and execution.

| File at the root | Purpose |
| --- | --- |
| [`README.md`](../README.md) | Project overview and local startup instructions for macOS, Windows and Linux. |
| [`.gitignore`](../.gitignore) | Keeps builds, uploads, local mail settings, logs and browser results out of Git. |
| [`docker-compose.yml`](../docker-compose.yml) | Starts an optional PostgreSQL 16 database with a persistent volume. The host port is 5433. Start the three application processes separately. |

### Documentation

| File in `docs/` | Purpose |
| --- | --- |
| [`SIH26043-technical-report.md`](../docs/SIH26043-technical-report.md) | Editable technical report for the project. |
| [`SIH26043-technical-report.pdf`](../docs/SIH26043-technical-report.pdf) | PDF version for reading and sharing. |
| [`aws-first-deployment.md`](../docs/aws-first-deployment.md) | Walkthrough for the first AWS deployment. |
| [`operations.md`](operations.md) | Detailed configuration, email setup, tests, deployment checks, backup and recovery. |
| `project-guide.md` | This walkthrough and file index. |

### Development and verification scripts

| File in `scripts/` | Purpose |
| --- | --- |
| [`dev-email.sh`](../scripts/dev-email.sh) | Builds and starts the local Spring and Vite processes for email-enabled development. |
| [`e2e.py`](../scripts/e2e.py) | Exercises the live HTTP workflow with development logins. Writes sample records and checks dashboard changes. |
| [`postgres-workflow.sh`](../scripts/postgres-workflow.sh) | Runs selected database integration tests against a temporary PostgreSQL container. |
| [`rehearse-intake.py`](../scripts/rehearse-intake.py) | Sends concurrent synthetic reports with attachments and checks intake on a disposable environment. |

## Frontend

`frontend/` is the React application. `src/` holds its source, `public/` contains directly served files, and `e2e/` contains Playwright browser scenarios. For a visual change, start with `src/portal.css` and the component that renders the screen.

### Build and tooling

| File in `frontend/` | Purpose |
| --- | --- |
| [`README.md`](../frontend/README.md) | Describes page behavior, API contracts, setup and how to run the browser tests. |
| [`.env.example`](../frontend/.env.example) | Lists example Vite configuration values for local development. |
| [`.gitignore`](../frontend/.gitignore) | Excludes installed packages, local overrides, build output and editor files. |
| [`package.json`](../frontend/package.json) | Declares frontend dependencies and the npm commands for development, builds and tests. |
| [`package-lock.json`](../frontend/package-lock.json) | Pins the resolved dependency tree for reproducible npm installs. |
| [`index.html`](../frontend/index.html) | Supplies the browser page, root element and script that starts React. |
| [`vite.config.ts`](../frontend/vite.config.ts) | Configures Vite with the React plugin. |
| [`tsconfig.json`](../frontend/tsconfig.json) | Connects the application and tooling TypeScript configurations. |
| [`tsconfig.app.json`](../frontend/tsconfig.app.json) | Sets TypeScript checks and compilation options for the browser application. |
| [`tsconfig.node.json`](../frontend/tsconfig.node.json) | Sets TypeScript options for build tooling running in Node.js. |
| [`eslint.config.js`](../frontend/eslint.config.js) | Defines static checks for TypeScript, React hooks and component exports. |
| [`vitest.config.ts`](../frontend/vitest.config.ts) | Configures the component and unit test environment. |
| [`playwright.config.ts`](../frontend/playwright.config.ts) | Configures Chromium, the base URL, timeouts and browser failure evidence. |

### Application shell, access and shared code

| File in `frontend/src/` | Purpose |
| --- | --- |
| [`main.tsx`](../frontend/src/main.tsx) | Mounts React in the root element and imports the active stylesheet. |
| [`App.tsx`](../frontend/src/App.tsx) | Builds the page layout, navigation, notification badge, router and page selection. |
| [`portal.css`](../frontend/src/portal.css) | Styles the current application, including responsive layouts, cards, forms and review panels. |
| [`page-routes.ts`](../frontend/src/page-routes.ts) | Lists page paths, role landing pages and the four admin queues. |
| [`routes.tsx`](../frontend/src/routes.tsx) | Guards restricted routes and remembers where a signed-out visitor wanted to go. |
| [`auth-context.ts`](../frontend/src/auth-context.ts) | Defines the shared authentication state and the useAuth hook. |
| [`auth.tsx`](../frontend/src/auth.tsx) | Restores a session, loads the current account and updates React on login or logout. |
| [`session.ts`](../frontend/src/session.ts) | Stores the bearer token in sessionStorage, validates its shape and schedules expiry. |
| [`api.ts`](../frontend/src/api.ts) | Sends requests to Spring, attaches credentials, translates errors and handles file and audio requests. |
| [`types.ts`](../frontend/src/types.ts) | Describes the TypeScript shapes of API requests, responses, roles and workflow states. |
| [`components.tsx`](../frontend/src/components.tsx) | Reusable loading and error displays. |
| [`challenge-options.ts`](../frontend/src/challenge-options.ts) | Maps categories, statuses and transitions to UI labels and lists selectable options. |
| [`challenge-validation.ts`](../frontend/src/challenge-validation.ts) | Checks the citizen form and accepted upload types before submission. |
| [`explorer-filters.ts`](../frontend/src/explorer-filters.ts) | Reads and validates public explorer filters from the URL. |
| [`list-order.ts`](../frontend/src/list-order.ts) | Defines accepted sort orders and parses the selected order. |
| [`SortSelect.tsx`](../frontend/src/SortSelect.tsx) | Renders the shared sort menu. |
| [`Login.tsx`](../frontend/src/Login.tsx) | Presents sign-in options, phone registration and one-time code verification. |
| [`EmailLogin.tsx`](../frontend/src/EmailLogin.tsx) | Handles email access, activation, password reset, verification and linking an email to an account. |

### Public and citizen screens

| File in `frontend/src/` | Purpose |
| --- | --- |
| [`public-pages.tsx`](../frontend/src/public-pages.tsx) | Renders the landing page, public challenge lists and searchable explorer. |
| [`citizen-pages.tsx`](../frontend/src/citizen-pages.tsx) | Displays My challenges, private actions and notifications with read controls. |
| [`SubmitChallenge.tsx`](../frontend/src/SubmitChallenge.tsx) | Collects the report, coordinates, media and consent. Supports recording, transcription, preview and submission. |
| [`LocationPicker.tsx`](../frontend/src/LocationPicker.tsx) | Connects the Leaflet map, location selection and browser geolocation to the report form. |
| [`VoiceNote.tsx`](../frontend/src/VoiceNote.tsx) | Lets the reporter preview an audio file before it is sent. |
| [`ChallengeDescription.tsx`](../frontend/src/ChallengeDescription.tsx) | Displays report text, available transcripts and a recording the viewer can access. |
| [`ChallengeDetail.tsx`](../frontend/src/ChallengeDetail.tsx) | Loads a single report and renders role-specific actions, private media, status, confirmation and the event timeline. |
| [`NextAction.tsx`](../frontend/src/NextAction.tsx) | Displays the next step, responsible role and deadline supplied by Spring. |
| [`ClarificationPanel.tsx`](../frontend/src/ClarificationPanel.tsx) | Shows private admin questions, citizen replies and read-only history. |
| [`ChallengeFollowUps.tsx`](../frontend/src/ChallengeFollowUps.tsx) | Lets citizens report a recurring issue and government reviewers record their response. |
| [`PublicationPanel.tsx`](../frontend/src/PublicationPanel.tsx) | Manages correction or withdrawal requests, moderation decisions and visibility history. |
| [`TranscriptEditor.tsx`](../frontend/src/TranscriptEditor.tsx) | Lets the owner generate, edit and publish a transcript separately from recording consent. |

### Admin, university, industry and government screens

| File in `frontend/src/` | Purpose |
| --- | --- |
| [`admin-pages.tsx`](../frontend/src/admin-pages.tsx) | Renders the moderation, allocation, overdue and publication queues plus account provisioning. |
| [`DuplicateReview.tsx`](../frontend/src/DuplicateReview.tsx) | Lists candidates, compares two reports side by side and confirms which original to keep. |
| [`OrganizationPicker.tsx`](../frontend/src/OrganizationPicker.tsx) | Helps an admin select an organization when provisioning an account. |
| [`PartnerApplications.tsx`](../frontend/src/PartnerApplications.tsx) | Renders partner registration fields and admin review of applications. |
| [`university-pages.tsx`](../frontend/src/university-pages.tsx) | Implements the inbox, department and faculty editing, project workspace, team, milestones and impact editor. |
| [`ProposalEditor.tsx`](../frontend/src/ProposalEditor.tsx) | Manages generated proposal text, review, discard and save or project creation. |
| [`SponsorPilots.tsx`](../frontend/src/SponsorPilots.tsx) | Renders invitations, estimates, offers, decisions and pilot inboxes across roles. |
| [`industry-pages.tsx`](../frontend/src/industry-pages.tsx) | Shows projects seeking support and the signed-in organization’s existing pledges. |
| [`PledgeForm.tsx`](../frontend/src/PledgeForm.tsx) | Collects funding, mentorship or in-kind commitments and keeps a retry key for the submission. |
| [`PledgeFulfillment.tsx`](../frontend/src/PledgeFulfillment.tsx) | Shows balances and installment history. Handles reporting a delivery and acknowledging receipt. |
| [`government-pages.tsx`](../frontend/src/government-pages.tsx) | Combines the government dashboard, charts, project directory and pending issue queue. |

### Other stylesheets

| File in `frontend/src/` | Purpose |
| --- | --- |
| [`App.css`](../frontend/src/App.css) | Starter stylesheet outside the active import chain. |
| [`index.css`](../frontend/src/index.css) | Starter global styles outside the active import chain. |

### Images and logos

| File in `frontend/src/assets/` | Purpose |
| --- | --- |
| [`hero.png`](../frontend/src/assets/hero.png) | Image asset currently outside the active UI import chain. |
| [`react.svg`](../frontend/src/assets/react.svg) | React logo asset currently unused by the app. |
| [`vite.svg`](../frontend/src/assets/vite.svg) | Vite logo asset currently unused by the app. |

### Public assets

| File in `frontend/public/` | Purpose |
| --- | --- |
| [`favicon.svg`](../frontend/public/favicon.svg) | Static icon available at the web root. |
| [`icons.svg`](../frontend/public/icons.svg) | SVG icon collection available as a public asset. |

## Java backend

`core-platform/src/main/` contains the running application. Inside `java/in/sih/`, `platform/` holds Spring packages grouped by feature. Its sibling `operator/` holds the separate onboarding tool. `src/main/resources/` supplies configuration and database migrations. Tests live under `src/test/`.

### Build and entry points

| File in `core-platform/` | Purpose |
| --- | --- |
| [`pom.xml`](../core-platform/pom.xml) | Maven project definition for Java 21, Spring Boot, persistence, security, API docs, packaging and tests. |
| [`src/main/java/in/sih/operator/ProductionOnboarding.java`](../core-platform/src/main/java/in/sih/operator/ProductionOnboarding.java) | Separate command-line tool to bootstrap an admin, add an organization, deactivate an account or link email. |
| [`src/main/java/in/sih/platform/PlatformApplication.java`](../core-platform/src/main/java/in/sih/platform/PlatformApplication.java) | Starts Spring Boot and discovers application components below the platform package. |

### Shared configuration and errors

| File in `core-platform/src/main/java/in/sih/platform/config/` | Purpose |
| --- | --- |
| [`BaseEntity.java`](../core-platform/src/main/java/in/sih/platform/config/BaseEntity.java) | Gives database entities a generated UUID and creation time. |
| [`MutableEntity.java`](../core-platform/src/main/java/in/sih/platform/config/MutableEntity.java) | Adds an update timestamp for editable records. |
| [`SecurityConfig.java`](../core-platform/src/main/java/in/sih/platform/config/SecurityConfig.java) | Configures the Spring Security request filters, public paths, authentication and access-denied responses. |
| [`FrontendConfig.java`](../core-platform/src/main/java/in/sih/platform/config/FrontendConfig.java) | Sets allowed browser origins and describes bearer authentication for OpenAPI. |
| [`ApiErrors.java`](../core-platform/src/main/java/in/sih/platform/config/ApiErrors.java) | Builds a consistent JSON error body and writes security errors to HTTP responses. |
| [`ApiExceptionHandler.java`](../core-platform/src/main/java/in/sih/platform/config/ApiExceptionHandler.java) | Converts exceptions and validation failures into API responses with status and field feedback. |
| [`ListOrder.java`](../core-platform/src/main/java/in/sih/platform/config/ListOrder.java) | Converts supported ordering choices into database sort instructions. |
| [`DevDataSeeder.java`](../core-platform/src/main/java/in/sih/platform/config/DevDataSeeder.java) | Populates a development database with sample users, organizations, faculty, reports and workflow records. |
| [`OperationalMetrics.java`](../core-platform/src/main/java/in/sih/platform/config/OperationalMetrics.java) | Records elapsed time for named platform operations using Micrometer. |

### Authentication and account recovery

| File in `core-platform/src/main/java/in/sih/platform/auth/` | Purpose |
| --- | --- |
| [`AuthController.java`](../core-platform/src/main/java/in/sih/platform/auth/AuthController.java) | Accepts phone registration, OTP requests and verification under /api/auth. |
| [`AuthService.java`](../core-platform/src/main/java/in/sih/platform/auth/AuthService.java) | Creates citizen accounts, requests login codes and issues signed access tokens. |
| [`AuthConfig.java`](../core-platform/src/main/java/in/sih/platform/auth/AuthConfig.java) | Supplies the clock, JWT key, encoder, decoder and token validation rules. |
| [`AccountOtp.java`](../core-platform/src/main/java/in/sih/platform/auth/AccountOtp.java) | Stores a user’s phone code digest, expiry, resend time and attempt count. |
| [`AccountOtpRepository.java`](../core-platform/src/main/java/in/sih/platform/auth/AccountOtpRepository.java) | Loads and saves the current phone code record by user ID. |
| [`OtpService.java`](../core-platform/src/main/java/in/sih/platform/auth/OtpService.java) | Creates and verifies phone codes and enforces expiry, retry and resend rules. |
| [`OtpDelivery.java`](../core-platform/src/main/java/in/sih/platform/auth/OtpDelivery.java) | Interface for sending a phone verification code. |
| [`MockOtpDelivery.java`](../core-platform/src/main/java/in/sih/platform/auth/MockOtpDelivery.java) | Writes the code to the development log so local logins can be tested. |
| [`UnavailableOtpDelivery.java`](../core-platform/src/main/java/in/sih/platform/auth/UnavailableOtpDelivery.java) | Returns an unavailable response when there is no live phone delivery provider. |
| [`EmailAuthController.java`](../core-platform/src/main/java/in/sih/platform/auth/EmailAuthController.java) | Exposes registration, activation, password reset, email login, verification and account linking. |
| [`EmailIdentityService.java`](../core-platform/src/main/java/in/sih/platform/auth/EmailIdentityService.java) | Coordinates email credentials, one-time verification, recovery and login. |
| [`EmailMail.java`](../core-platform/src/main/java/in/sih/platform/auth/EmailMail.java) | Composes and dispatches account emails through the configured mail service. |
| [`EmailChallenge.java`](../core-platform/src/main/java/in/sih/platform/auth/EmailChallenge.java) | Stores a time-limited email verification or recovery request. |
| [`EmailChallengeRepository.java`](../core-platform/src/main/java/in/sih/platform/auth/EmailChallengeRepository.java) | Finds requests by digest, locks records, invalidates old requests and fetches expired ones. |
| [`IdentitySecrets.java`](../core-platform/src/main/java/in/sih/platform/auth/IdentitySecrets.java) | Normalizes email addresses, generates random tokens and computes keyed digests. |
| [`IdentityBucket.java`](../core-platform/src/main/java/in/sih/platform/auth/IdentityBucket.java) | Stores counters used to limit identity requests and deliveries. |
| [`IdentityLimit.java`](../core-platform/src/main/java/in/sih/platform/auth/IdentityLimit.java) | Applies per-source and per-account limits and reserves mail delivery quota. |
| [`IdentityCleanup.java`](../core-platform/src/main/java/in/sih/platform/auth/IdentityCleanup.java) | Periodically removes expired identity data when email authentication is enabled. |

### Accounts, partners, faculty and role-specific views

| File in `core-platform/src/main/java/in/sih/platform/user/` | Purpose |
| --- | --- |
| [`User.java`](../core-platform/src/main/java/in/sih/platform/user/User.java) | Represents an account, its role, credentials, active state and organization. |
| [`Role.java`](../core-platform/src/main/java/in/sih/platform/user/Role.java) | Defines the five account roles used in authorization and workflow rules. |
| [`UserRepository.java`](../core-platform/src/main/java/in/sih/platform/user/UserRepository.java) | Finds accounts, locks them for updates and checks active credentials. |
| [`CurrentUserController.java`](../core-platform/src/main/java/in/sih/platform/user/CurrentUserController.java) | Returns the signed-in account from /api/users/me. |
| [`PlannedApiController.java`](../core-platform/src/main/java/in/sih/platform/user/PlannedApiController.java) | Live routes for My challenges, transcription, departments, faculty, organization options, the university inbox and account provisioning. |
| [`PlannedApiService.java`](../core-platform/src/main/java/in/sih/platform/user/PlannedApiService.java) | Builds role-specific views and handles those operations, including the merged flag and pending replies on citizen reports. |
| [`FacultyProfile.java`](../core-platform/src/main/java/in/sih/platform/user/FacultyProfile.java) | Describes a faculty member’s university, department, expertise and biography. |
| [`FacultyProfileRepository.java`](../core-platform/src/main/java/in/sih/platform/user/FacultyProfileRepository.java) | Looks up faculty by organization and supplies profiles for matching and proposal drafting. |
| [`PartnerApplication.java`](../core-platform/src/main/java/in/sih/platform/user/PartnerApplication.java) | Records an organization’s application and its review outcome. |
| [`PartnerApplicationController.java`](../core-platform/src/main/java/in/sih/platform/user/PartnerApplicationController.java) | Accepts partner applications and status checks, admin decisions and direct registration. |
| [`PartnerApplicationService.java`](../core-platform/src/main/java/in/sih/platform/user/PartnerApplicationService.java) | Validates applications and handles approval, rejection and partner registration. |
| [`PartnerApplicationRepository.java`](../core-platform/src/main/java/in/sih/platform/user/PartnerApplicationRepository.java) | Looks up an application by reference digest, lists by status and locks it for review. |

### Organizations

| File in `core-platform/src/main/java/in/sih/platform/organization/` | Purpose |
| --- | --- |
| [`Organization.java`](../core-platform/src/main/java/in/sih/platform/organization/Organization.java) | Represents a university, industry partner or government organization. |
| [`OrganizationType.java`](../core-platform/src/main/java/in/sih/platform/organization/OrganizationType.java) | Defines organization categories separately from individual account roles. |
| [`OrganizationRepository.java`](../core-platform/src/main/java/in/sih/platform/organization/OrganizationRepository.java) | Finds organizations by type or name and checks for naming conflicts. |

### Report intake, privacy and follow-up

| File in `core-platform/src/main/java/in/sih/platform/challenge/` | Purpose |
| --- | --- |
| [`Challenge.java`](../core-platform/src/main/java/in/sih/platform/challenge/Challenge.java) | Main report entity. Holds location, owner, category, AI results, status, media paths, assignment, duplicate link and confirmation. |
| [`ChallengeInput.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeInput.java) | Declares the fields and validation constraints accepted for a new report. |
| [`ChallengeStatus.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeStatus.java) | Defines the report’s lifecycle states, including rejection. |
| [`Category.java`](../core-platform/src/main/java/in/sih/platform/challenge/Category.java) | Defines the supported civic problem categories. |
| [`AssignmentResponse.java`](../core-platform/src/main/java/in/sih/platform/challenge/AssignmentResponse.java) | Tracks a university’s pending, accepted or declined response separately from lifecycle status. |
| [`ChallengeController.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeController.java) | Handles submission, report lists and detail, attachments, transcript, transitions, assignment, response and fix confirmation. |
| [`ChallengeService.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeService.java) | Validates intake, calls AI and storage, saves the report, flags duplicates and builds views with appropriate privacy and actions. |
| [`ChallengeRepository.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeRepository.java) | Queries reports, retrieves nearby candidates, locks rows for merges and supplies workload and dashboard data. |
| [`LocalAttachmentStorage.java`](../core-platform/src/main/java/in/sih/platform/challenge/LocalAttachmentStorage.java) | Validates uploaded media and manages file storage and retrieval on disk. |
| [`Clarification.java`](../core-platform/src/main/java/in/sih/platform/challenge/Clarification.java) | Records an admin’s private question and the citizen’s reply. |
| [`ClarificationController.java`](../core-platform/src/main/java/in/sih/platform/challenge/ClarificationController.java) | Routes question, reply and history requests. |
| [`ClarificationService.java`](../core-platform/src/main/java/in/sih/platform/challenge/ClarificationService.java) | Checks who can read or reply and limits questions to eligible, unmerged submissions. |
| [`ClarificationRepository.java`](../core-platform/src/main/java/in/sih/platform/challenge/ClarificationRepository.java) | Loads question history and identifies reports with an outstanding reply. |
| [`PublicationEntry.java`](../core-platform/src/main/java/in/sih/platform/challenge/PublicationEntry.java) | Stores a publication request or moderation decision for the audit history. |
| [`PublicationController.java`](../core-platform/src/main/java/in/sih/platform/challenge/PublicationController.java) | Routes audio consent, publication history, citizen requests and admin decisions. |
| [`PublicationService.java`](../core-platform/src/main/java/in/sih/platform/challenge/PublicationService.java) | Applies visibility changes for reports, recordings and transcripts and checks who may request or review them. |
| [`PublicationEntryRepository.java`](../core-platform/src/main/java/in/sih/platform/challenge/PublicationEntryRepository.java) | Retrieves publication history and finds requests still awaiting review. |
| [`ChallengeFollowUp.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeFollowUp.java) | Stores a persistent or recurring problem, the citizen’s submission key and the government review. |
| [`ChallengeFollowUpController.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeFollowUpController.java) | Exposes report history, issue submission, the government queue and review endpoints. |
| [`ChallengeFollowUpService.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeFollowUpService.java) | Checks eligibility and privacy, handles retried submissions and sends follow-up notifications. |
| [`ChallengeFollowUpRepository.java`](../core-platform/src/main/java/in/sih/platform/challenge/ChallengeFollowUpRepository.java) | Finds private histories, unanswered issues and existing submissions by retry key. |

### Lifecycle and permissions

| File in `core-platform/src/main/java/in/sih/platform/workflow/` | Purpose |
| --- | --- |
| [`TransitionPolicy.java`](../core-platform/src/main/java/in/sih/platform/workflow/TransitionPolicy.java) | Lists allowed state changes and the roles allowed to make each one. |
| [`WorkflowService.java`](../core-platform/src/main/java/in/sih/platform/workflow/WorkflowService.java) | Checks ownership and evidence, executes transitions, handles assignment and confirmation, and records events and notifications. |
| [`NextAction.java`](../core-platform/src/main/java/in/sih/platform/workflow/NextAction.java) | Derives the responsible role, instruction and optional deadline displayed to a user. |
| [`ChallengeEvent.java`](../core-platform/src/main/java/in/sih/platform/workflow/ChallengeEvent.java) | Stores an entry in a report’s history, including the actor and transition. |
| [`ChallengeEventRepository.java`](../core-platform/src/main/java/in/sih/platform/workflow/ChallengeEventRepository.java) | Reads the timeline in order and calculates time spent in completed stages. |

### Java connection to the AI service

| File in `core-platform/src/main/java/in/sih/platform/ai/` | Purpose |
| --- | --- |
| [`AiClient.java`](../core-platform/src/main/java/in/sih/platform/ai/AiClient.java) | Defines the Java interface and data exchanged for classification, embeddings, transcription and drafts. |
| [`HttpAiClient.java`](../core-platform/src/main/java/in/sih/platform/ai/HttpAiClient.java) | Calls the FastAPI endpoints over HTTP and checks model responses before use. |
| [`ChallengeEnrichment.java`](../core-platform/src/main/java/in/sih/platform/ai/ChallengeEnrichment.java) | Gets category and embedding suggestions during intake and switches uncertain or failed reports to manual review. |

### Moderation, duplicates and assignment

| File in `core-platform/src/main/java/in/sih/platform/matching/` | Purpose |
| --- | --- |
| [`AdminMatchingController.java`](../core-platform/src/main/java/in/sih/platform/matching/AdminMatchingController.java) | Serves admin queues, duplicate candidates, keep-separate decisions, merges, category confirmation and university rankings. |
| [`ModerationQueue.java`](../core-platform/src/main/java/in/sih/platform/matching/ModerationQueue.java) | Defines which reports need moderation and measures the age of the oldest pending report. |
| [`DuplicateService.java`](../core-platform/src/main/java/in/sih/platform/matching/DuplicateService.java) | Finds nearby similar reports, ranks candidates and merges affected counts with checks against double counting. |
| [`GeoService.java`](../core-platform/src/main/java/in/sih/platform/matching/GeoService.java) | Interface for calculating distance between locations. |
| [`HaversineGeoService.java`](../core-platform/src/main/java/in/sih/platform/matching/HaversineGeoService.java) | Calculates great-circle distance in kilometres from latitude and longitude. |
| [`SimilarityService.java`](../core-platform/src/main/java/in/sih/platform/matching/SimilarityService.java) | Interface for comparing embedding vectors. |
| [`CosineSimilarityService.java`](../core-platform/src/main/java/in/sih/platform/matching/CosineSimilarityService.java) | Calculates cosine similarity and checks vector inputs. |
| [`VectorSupport.java`](../core-platform/src/main/java/in/sih/platform/matching/VectorSupport.java) | Decodes stored vectors and checks model compatibility before comparison. |
| [`MatchingService.java`](../core-platform/src/main/java/in/sih/platform/matching/MatchingService.java) | Ranks faculty and universities by semantic fit, expertise, distance, workload and acceptance history. |
| [`AssignmentRecord.java`](../core-platform/src/main/java/in/sih/platform/matching/AssignmentRecord.java) | Stores a university assignment attempt and its response. |
| [`AssignmentRecordRepository.java`](../core-platform/src/main/java/in/sih/platform/matching/AssignmentRecordRepository.java) | Retrieves the latest assignment and aggregates past responses for ranking. |
| [`AssignmentDeadlineJob.java`](../core-platform/src/main/java/in/sih/platform/matching/AssignmentDeadlineJob.java) | Periodically flags overdue pending assignments for reassignment and sends a notice. |

### Project work and sponsor pilots

| File in `core-platform/src/main/java/in/sih/platform/project/` | Purpose |
| --- | --- |
| [`Project.java`](../core-platform/src/main/java/in/sih/platform/project/Project.java) | Stores the university’s project for a challenge, including proposal and impact information. |
| [`ProjectRepository.java`](../core-platform/src/main/java/in/sih/platform/project/ProjectRepository.java) | Locates a project by challenge and queries projects for discovery and reporting. |
| [`CollaborationController.java`](../core-platform/src/main/java/in/sih/platform/project/CollaborationController.java) | Provides draft, project, team, milestone, pledge, industry and government project routes. |
| [`CollaborationService.java`](../core-platform/src/main/java/in/sih/platform/project/CollaborationService.java) | Creates and updates projects, controls access, manages teams and milestones and records ordinary pledges. |
| [`Team.java`](../core-platform/src/main/java/in/sih/platform/project/Team.java) | Represents the project’s named group of participants. |
| [`TeamRepository.java`](../core-platform/src/main/java/in/sih/platform/project/TeamRepository.java) | Finds the team attached to a project. |
| [`TeamMember.java`](../core-platform/src/main/java/in/sih/platform/project/TeamMember.java) | Connects a faculty profile to a team with a role. |
| [`TeamMemberRepository.java`](../core-platform/src/main/java/in/sih/platform/project/TeamMemberRepository.java) | Lists members and checks whether a faculty profile is in use. |
| [`TeamRole.java`](../core-platform/src/main/java/in/sih/platform/project/TeamRole.java) | Defines permitted team responsibilities such as lead and member. |
| [`Milestone.java`](../core-platform/src/main/java/in/sih/platform/project/Milestone.java) | Stores a project deliverable, due date, progress and recorded outcome. |
| [`MilestoneRepository.java`](../core-platform/src/main/java/in/sih/platform/project/MilestoneRepository.java) | Retrieves the milestones for a project. |
| [`MilestoneStatus.java`](../core-platform/src/main/java/in/sih/platform/project/MilestoneStatus.java) | Defines milestone progress states. |
| [`SponsorPilot.java`](../core-platform/src/main/java/in/sih/platform/project/SponsorPilot.java) | Stores the sponsor-backed process for a challenge, including its current stage. |
| [`SponsorPilotController.java`](../core-platform/src/main/java/in/sih/platform/project/SponsorPilotController.java) | Routes pilot listings and actions using the challenge ID. |
| [`SponsorPilotService.java`](../core-platform/src/main/java/in/sih/platform/project/SponsorPilotService.java) | Enforces pilot invitations, estimates, offers, authorization, closure and pledge confirmation. |

### Funding, resources and receipts

| File in `core-platform/src/main/java/in/sih/platform/pledge/` | Purpose |
| --- | --- |
| [`Pledge.java`](../core-platform/src/main/java/in/sih/platform/pledge/Pledge.java) | Represents an industry commitment, its project, support type and promised amount or measure. |
| [`SupportType.java`](../core-platform/src/main/java/in/sih/platform/pledge/SupportType.java) | Defines funding, in-kind support and mentorship. |
| [`PledgeRepository.java`](../core-platform/src/main/java/in/sih/platform/pledge/PledgeRepository.java) | Queries commitments by organization and project, detects retries and aggregates support data. |
| [`PledgeEntry.java`](../core-platform/src/main/java/in/sih/platform/pledge/PledgeEntry.java) | Records one delivery installment or a receipt tied to a particular delivery. |
| [`PledgeEntryRepository.java`](../core-platform/src/main/java/in/sih/platform/pledge/PledgeEntryRepository.java) | Reads installment history, looks up retry keys and sums deliveries and receipts. |
| [`FulfillmentController.java`](../core-platform/src/main/java/in/sih/platform/pledge/FulfillmentController.java) | Routes pledge balances, measures, installment history, deliveries and receipts. |
| [`FulfillmentService.java`](../core-platform/src/main/java/in/sih/platform/pledge/FulfillmentService.java) | Validates amounts, permissions, available balances and retries when recording fulfillment. |

### In-app notifications

| File in `core-platform/src/main/java/in/sih/platform/notification/` | Purpose |
| --- | --- |
| [`Notification.java`](../core-platform/src/main/java/in/sih/platform/notification/Notification.java) | Stores a recipient’s message, associated report and read state. |
| [`NotificationRepository.java`](../core-platform/src/main/java/in/sih/platform/notification/NotificationRepository.java) | Retrieves notifications for the signed-in recipient. |
| [`NotificationService.java`](../core-platform/src/main/java/in/sih/platform/notification/NotificationService.java) | Selects recipients and creates messages for workflow changes, clarification, visibility and follow-up. |
| [`NotificationController.java`](../core-platform/src/main/java/in/sih/platform/notification/NotificationController.java) | Lists the user’s notifications and marks individual messages as read. |

### Government reporting

| File in `core-platform/src/main/java/in/sih/platform/analytics/` | Purpose |
| --- | --- |
| [`AnalyticsController.java`](../core-platform/src/main/java/in/sih/platform/analytics/AnalyticsController.java) | Serves the government analytics endpoint. |
| [`AnalyticsService.java`](../core-platform/src/main/java/in/sih/platform/analytics/AnalyticsService.java) | Aggregates counts, unique incidents, university participation, funding and time spent in stages. |

### Spring page forwarding

| File in `core-platform/src/main/java/in/sih/platform/web/` | Purpose |
| --- | --- |
| [`PageController.java`](../core-platform/src/main/java/in/sih/platform/web/PageController.java) | Forwards selected Spring page URLs to the small HTML files under static/pages. |

## Database and configuration

Spring uses the `dev` profile by default. Its H2 database lives in memory and resets when the process stops. The `prod` profile uses external database settings. The optional Compose service runs PostgreSQL. Uploaded media lives on disk, with paths stored in the report.

### Spring profiles

| File in `core-platform/src/main/resources/` | Purpose |
| --- | --- |
| [`application.yml`](../core-platform/src/main/resources/application.yml) | Shared defaults for profiles, ports, Flyway, authentication, uploads, AI thresholds and workflow timing. |
| [`application-dev.yml`](../core-platform/src/main/resources/application-dev.yml) | Development settings for the in-memory H2 database. |
| [`application-prod.yml`](../core-platform/src/main/resources/application-prod.yml) | Production database configuration using externally supplied connection settings. |

### Schema history

`db/migration/` holds Flyway scripts applied in version order. For a new schema change, add the next numbered migration and update the relevant entity and tests. Editing an already applied script can cause a checksum mismatch.

| File in `core-platform/src/main/resources/db/migration/` | Purpose |
| --- | --- |
| [`V1__initial_schema.sql`](../core-platform/src/main/resources/db/migration/V1__initial_schema.sql) | Creates the initial organization, user, faculty, report, event, project, team, milestone, pledge and notification tables. |
| [`V2__challenge_intake.sql`](../core-platform/src/main/resources/db/migration/V2__challenge_intake.sql) | Adds district, affected count, media paths and the citizen confirmation timestamp. |
| [`V3__matching.sql`](../core-platform/src/main/resources/db/migration/V3__matching.sql) | Adds duplicate and reassignment flags plus the history of university assignments. |
| [`V4__matching_reads.sql`](../core-platform/src/main/resources/db/migration/V4__matching_reads.sql) | Adds indexes for deadlines, matching, timelines, milestones and project lists. |
| [`V5__account_otp.sql`](../core-platform/src/main/resources/db/migration/V5__account_otp.sql) | Adds storage for per-account phone verification codes. |
| [`V6__challenge_clarification.sql`](../core-platform/src/main/resources/db/migration/V6__challenge_clarification.sql) | Creates private questions and replies with an index for report history. |
| [`V7__sponsor_pilot.sql`](../core-platform/src/main/resources/db/migration/V7__sponsor_pilot.sql) | Creates sponsor pilots and decision records and links pilots to reports. |
| [`V8__pledge_fulfillment.sql`](../core-platform/src/main/resources/db/migration/V8__pledge_fulfillment.sql) | Adds pledge quantities, units and delivery and receipt entries. |
| [`V9__challenge_follow_up.sql`](../core-platform/src/main/resources/db/migration/V9__challenge_follow_up.sql) | Adds private post-deployment issues and indexes history and pending reviews. |
| [`V10__published_transcript.sql`](../core-platform/src/main/resources/db/migration/V10__published_transcript.sql) | Stores the reviewed public transcript separately from audio. |
| [`V11__ordinary_pledge_retry.sql`](../core-platform/src/main/resources/db/migration/V11__ordinary_pledge_retry.sql) | Adds a submission key and uniqueness constraint to prevent duplicate pledges on retry. |
| [`V12__challenge_publication.sql`](../core-platform/src/main/resources/db/migration/V12__challenge_publication.sql) | Adds media consent, visibility flags and a publication decision history. |
| [`V13__email_credentials.sql`](../core-platform/src/main/resources/db/migration/V13__email_credentials.sql) | Adds email credentials, verification challenges and rate-limit storage. |
| [`V14__partner_application.sql`](../core-platform/src/main/resources/db/migration/V14__partner_application.sql) | Creates partner applications and their review queue index. |
| [`V15__category_confirmation.sql`](../core-platform/src/main/resources/db/migration/V15__category_confirmation.sql) | Records whether an admin has confirmed a category independently of the suggested value. |
| [`V16__duplicate_lookup.sql`](../core-platform/src/main/resources/db/migration/V16__duplicate_lookup.sql) | Adds a latitude index to narrow nearby-report searches. |

### Spring HTML pages

`static/pages/` contains small HTML reference pages served by `PageController`. Several still describe now-implemented routes as missing. For the current screens, use React. For live API behavior, follow the Java controller, including `PlannedApiController` for departments, the university inbox and My challenges.

| File in `core-platform/src/main/resources/static/pages/` | Purpose |
| --- | --- |
| [`landing.html`](../core-platform/src/main/resources/static/pages/landing.html) | Simple introduction and links to challenge APIs. |
| [`login.html`](../core-platform/src/main/resources/static/pages/login.html) | Points to phone registration and authentication calls. |
| [`explore.html`](../core-platform/src/main/resources/static/pages/explore.html) | Links to the public challenge list. |
| [`challenge.html`](../core-platform/src/main/resources/static/pages/challenge.html) | Describes fetching a challenge and role-specific actions. |
| [`submit.html`](../core-platform/src/main/resources/static/pages/submit.html) | Describes submitting JSON or multipart reports. |
| [`my-challenges.html`](../core-platform/src/main/resources/static/pages/my-challenges.html) | Citizen page stub with a notification link. |
| [`validation.html`](../core-platform/src/main/resources/static/pages/validation.html) | Links to the moderation queue and describes duplicate and category actions. |
| [`allocation.html`](../core-platform/src/main/resources/static/pages/allocation.html) | Links to the allocation queue and describes university matching. |
| [`departments.html`](../core-platform/src/main/resources/static/pages/departments.html) | Older instructions for department and faculty APIs. |
| [`inbox.html`](../core-platform/src/main/resources/static/pages/inbox.html) | Older instructions for handling a university assignment. |
| [`project.html`](../core-platform/src/main/resources/static/pages/project.html) | Describes reading and updating project work. |
| [`industry.html`](../core-platform/src/main/resources/static/pages/industry.html) | Points to project discovery and industry support APIs. |
| [`government.html`](../core-platform/src/main/resources/static/pages/government.html) | Links to government analytics. |

## AI service

`ai-service/app/` contains the Python application. An embedding is a list of numbers representing text. Spring uses it to compare reports and rank expertise. Python supplies the predictions. Spring applies the policy and an admin chooses whether to merge.

For real inference, follow the [AI setup guide](../ai-service/README.md). `AI_MODE=real` enables provider selection. The selected providers also need their model files and runtimes. For example, the local Qwen embedding provider expects a running socket server, while the proposal provider invokes a local executable.

### Python setup and evaluation

| File in `ai-service/` | Purpose |
| --- | --- |
| [`README.md`](../ai-service/README.md) | Describes model setup, provider selection, local runtimes, evaluation commands and measured results. |
| [`.gitignore`](../ai-service/.gitignore) | Excludes Python caches, package metadata and the local virtual environment. |
| [`pyproject.toml`](../ai-service/pyproject.toml) | Declares Python requirements, installable packages, dependencies and test settings. |
| [`constraints.txt`](../ai-service/constraints.txt) | Constrains dependency versions when installing the Python service. |
| [`evaluate.py`](../ai-service/evaluate.py) | Compares provider predictions with labeled examples for classification, duplicate matching, transcription and drafting. |

### FastAPI and model implementations

| File in `ai-service/app/` | Purpose |
| --- | --- |
| [`__init__.py`](../ai-service/app/__init__.py) | Marks app as an importable Python package. |
| [`main.py`](../ai-service/app/main.py) | Serves FastAPI health, classification, embedding, speech and proposal endpoints and maps errors to responses. |
| [`schemas.py`](../ai-service/app/schemas.py) | Validates request and response shapes with Pydantic, including text lengths compatible with Java. |
| [`settings.py`](../ai-service/app/settings.py) | Reads AI_MODE, provider names, model locations, socket and executable settings. The default mode is mock. |
| [`services.py`](../ai-service/app/services.py) | Defines provider interfaces, mock implementations and selection of configured real providers. |
| [`local_models.py`](../ai-service/app/local_models.py) | Implements local text encoders and category prediction, including MiniLM and DeBERTa variants. |
| [`local_embeddings.py`](../ai-service/app/local_embeddings.py) | Sends text to a local Qwen embedding server over a Unix socket and reads its vector. |
| [`local_speech.py`](../ai-service/app/local_speech.py) | Decodes audio and runs the local Whisper transcription model. |
| [`local_draft.py`](../ai-service/app/local_draft.py) | Verifies the local model and uses constrained Qwen selection to choose a method for a reviewable proposal template. |

## Tests

To see how to run each suite, use [Tests and builds](operations.md#tests-and-builds). Frontend component tests run with Vitest. Browser scenarios use Playwright. Several Java integration suites need PostgreSQL and explicit setup through `scripts/postgres-workflow.sh`. The Python tests use pytest.

### React component and unit tests

| File in `frontend/src/` | Purpose |
| --- | --- |
| [`test-setup.ts`](../frontend/src/test-setup.ts) | Shared initialization for frontend tests. |
| [`foundation.test.tsx`](../frontend/src/foundation.test.tsx) | Checks shared app behavior such as routing, authentication and API handling. |
| [`Login.test.tsx`](../frontend/src/Login.test.tsx) | Tests sign-in and account access forms and their error states. |
| [`public-pages.test.tsx`](../frontend/src/public-pages.test.tsx) | Tests exploration, report detail, role visibility, private links and lifecycle controls. |
| [`citizen-pages.test.tsx`](../frontend/src/citizen-pages.test.tsx) | Checks submission, citizen lists, status guidance and notification behavior. |
| [`admin-pages.test.tsx`](../frontend/src/admin-pages.test.tsx) | Covers queue actions, duplicate comparison, assignment, retries and provisioning. |
| [`university-pages.test.tsx`](../frontend/src/university-pages.test.tsx) | Covers the inbox, proposal and project workspace, team and milestone interactions. |
| [`industry-government-pages.test.tsx`](../frontend/src/industry-government-pages.test.tsx) | Tests pledge forms, dashboard refresh, funded projects, analytics and government actions. |
| [`ChallengeFollowUps.test.tsx`](../frontend/src/ChallengeFollowUps.test.tsx) | Tests private recurrence reports, reviews, pagination and retries after failures. |
| [`ClarificationPanel.test.tsx`](../frontend/src/ClarificationPanel.test.tsx) | Checks question and reply flows, permission states and refresh recovery. |
| [`PledgeFulfillment.test.tsx`](../frontend/src/PledgeFulfillment.test.tsx) | Checks decimal limits, balances, duplicate retry protection, deliveries and receipts. |
| [`SponsorPilots.test.tsx`](../frontend/src/SponsorPilots.test.tsx) | Exercises sponsor pilot decisions and controls for each participating role. |

### Browser scenarios

| File in `frontend/e2e/` | Purpose |
| --- | --- |
| [`helpers.ts`](../frontend/e2e/helpers.ts) | Shared browser steps for fresh development OTPs, submitting reports, finding the right row and changing status. |
| [`gumla.spec.ts`](../frontend/e2e/gumla.spec.ts) | Runs a borewell report through all five roles to citizen confirmation. Also checks private photos and merging. |
| [`clarification.spec.ts`](../frontend/e2e/clarification.spec.ts) | Follows an admin question to a citizen reply and back to admin validation. |
| [`email-onboarding.spec.ts`](../frontend/e2e/email-onboarding.spec.ts) | Uses captured test mail to verify activation, password reset and partner approval. |
| [`fallback.spec.ts`](../frontend/e2e/fallback.spec.ts) | Verifies a report survives an AI outage and reaches manual review. Requires the outage test flag. |
| [`permissions.spec.ts`](../frontend/e2e/permissions.spec.ts) | Tests sign-in redirects, access denial, form correction and wrong OTP feedback. |
| [`sponsor-pilot.spec.ts`](../frontend/e2e/sponsor-pilot.spec.ts) | Follows a sponsored case through funding, receipts, deployment and government follow-up. |
| [`voice-note.spec.ts`](../frontend/e2e/voice-note.spec.ts) | Checks recording preview, publication and withdrawal independently of transcript publication. |
| [`admin-layout.spec.ts`](../frontend/e2e/admin-layout.spec.ts) | Checks duplicate comparison, merge controls and recovery on wide and narrow screens. |
| [`citizen-layout.spec.ts`](../frontend/e2e/citizen-layout.spec.ts) | Checks citizen corrections, privacy controls and replies at two screen widths. |
| [`public-layout.spec.ts`](../frontend/e2e/public-layout.spec.ts) | Tests public discovery, recovery and navigation across roles and screen sizes. |
| [`support-layout.spec.ts`](../frontend/e2e/support-layout.spec.ts) | Tests sponsor, delivery, receipt and follow-up screens at different widths. |
| [`university-layout.spec.ts`](../frontend/e2e/university-layout.spec.ts) | Tests university decisions and project work on desktop and narrow screens. |

### Spring tests

`core-platform/src/test/java/in/sih/` mirrors the application packages. The first part of each path tells you which feature the test exercises.

| File in `core-platform/src/test/java/in/sih/` | Purpose |
| --- | --- |
| [`operator/ProductionOnboardingIT.java`](../core-platform/src/test/java/in/sih/operator/ProductionOnboardingIT.java) | Tests the production account and organization command-line operations. |
| [`platform/SkeletonIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/SkeletonIntegrationTest.java) | Checks that migrations, development seed data and API documentation work together. |
| [`platform/ai/AiMatchingIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/ai/AiMatchingIntegrationTest.java) | Exercises enrichment, review permissions, duplicate handling, category decisions and ranking. |
| [`platform/ai/ProposalHttpTest.java`](../core-platform/src/test/java/in/sih/platform/ai/ProposalHttpTest.java) | Checks draft requests and malformed or unavailable AI responses. |
| [`platform/ai/TranscriptionHttpTest.java`](../core-platform/src/test/java/in/sih/platform/ai/TranscriptionHttpTest.java) | Checks the Python speech API contract and outage handling. |
| [`platform/analytics/AnalyticsServiceTest.java`](../core-platform/src/test/java/in/sih/platform/analytics/AnalyticsServiceTest.java) | Verifies public group links, report counts and time spent in completed stages. |
| [`platform/auth/AuthIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/auth/AuthIntegrationTest.java) | Tests phone login, tokens and authorization across roles. |
| [`platform/auth/EmailIdentityIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/auth/EmailIdentityIntegrationTest.java) | Covers citizen registration, verification, recovery, partner decisions and delivery failures. |
| [`platform/auth/EmailIdentityMigrationTest.java`](../core-platform/src/test/java/in/sih/platform/auth/EmailIdentityMigrationTest.java) | Verifies existing phone accounts and related work survive the email upgrade. |
| [`platform/auth/EmailIdentityPostgresIT.java`](../core-platform/src/test/java/in/sih/platform/auth/EmailIdentityPostgresIT.java) | Checks email login after a restart and rate limits shared across instances. |
| [`platform/auth/OtpAndStorageIT.java`](../core-platform/src/test/java/in/sih/platform/auth/OtpAndStorageIT.java) | Checks shared OTP state and reopening private uploads across application instances. |
| [`platform/challenge/ChallengeFollowUpIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/challenge/ChallengeFollowUpIntegrationTest.java) | Tests recurring issues, privacy, notifications and preservation of the original fix confirmation. |
| [`platform/challenge/ChallengeFollowUpPostgresIT.java`](../core-platform/src/test/java/in/sih/platform/challenge/ChallengeFollowUpPostgresIT.java) | Exercises concurrent reports, retries, rollback and history after restart. |
| [`platform/challenge/ClarificationIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/challenge/ClarificationIntegrationTest.java) | Checks private question exchanges, permissions, closure and notification recipients. |
| [`platform/challenge/ClarificationMigrationFixture.java`](../core-platform/src/test/java/in/sih/platform/challenge/ClarificationMigrationFixture.java) | Prepares earlier database records to test upgrades involving private questions. |
| [`platform/challenge/ClarificationPostgresIT.java`](../core-platform/src/test/java/in/sih/platform/challenge/ClarificationPostgresIT.java) | Tests concurrent replies and closures and the durability of private history. |
| [`platform/challenge/FollowUpMigrationFixture.java`](../core-platform/src/test/java/in/sih/platform/challenge/FollowUpMigrationFixture.java) | Builds older deployment data for testing the follow-up migration. |
| [`platform/challenge/PublicationPostgresIT.java`](../core-platform/src/test/java/in/sih/platform/challenge/PublicationPostgresIT.java) | Tests existing media privacy after migration, competing decisions and restart behavior. |
| [`platform/config/ApiExceptionHandlerTest.java`](../core-platform/src/test/java/in/sih/platform/config/ApiExceptionHandlerTest.java) | Verifies API error responses, safe diagnostics and disconnected clients. |
| [`platform/matching/MatchingPerformanceTest.java`](../core-platform/src/test/java/in/sih/platform/matching/MatchingPerformanceTest.java) | Measures database reads and matching work, pagination, sorting and behavior during AI outages. |
| [`platform/matching/MatchingServicesTest.java`](../core-platform/src/test/java/in/sih/platform/matching/MatchingServicesTest.java) | Checks distance calculations, edge coordinates and vector comparisons. |
| [`platform/matching/MatchingTestDatabase.java`](../core-platform/src/test/java/in/sih/platform/matching/MatchingTestDatabase.java) | Provides database setup for matching tests. |
| [`platform/project/CollaborationIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/project/CollaborationIntegrationTest.java) | Exercises assignment acceptance, proposal fallback, project permissions and collaboration. |
| [`platform/project/FulfillmentIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/project/FulfillmentIntegrationTest.java) | Tests partial delivery, receipts, duplicate requests and competing balance updates. |
| [`platform/project/PlannedApiIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/project/PlannedApiIntegrationTest.java) | Checks the citizen list, transcription, assignment inbox, provisioning and list ordering. |
| [`platform/project/SponsorPilotIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/project/SponsorPilotIntegrationTest.java) | Covers partial offers, project creation, withdrawals and concurrent pledge confirmation. |
| [`platform/web/PageControllerTest.java`](../core-platform/src/test/java/in/sih/platform/web/PageControllerTest.java) | Checks the small Spring-served HTML pages and their links. |
| [`platform/workflow/NextActionTest.java`](../core-platform/src/test/java/in/sih/platform/workflow/NextActionTest.java) | Verifies guidance for active, merged, terminal and overdue reports. |
| [`platform/workflow/PostgresWorkflowIT.java`](../core-platform/src/test/java/in/sih/platform/workflow/PostgresWorkflowIT.java) | Tests concurrent writes, the lifecycle and durable event and notification history on PostgreSQL. |
| [`platform/workflow/TransitionPolicyTest.java`](../core-platform/src/test/java/in/sih/platform/workflow/TransitionPolicyTest.java) | Checks permitted and forbidden role and state combinations. |
| [`platform/workflow/WorkflowIntegrationTest.java`](../core-platform/src/test/java/in/sih/platform/workflow/WorkflowIntegrationTest.java) | Exercises lifecycle changes and their effects on reports, history and users. |
| [`platform/workflow/WorkflowServiceTest.java`](../core-platform/src/test/java/in/sih/platform/workflow/WorkflowServiceTest.java) | Checks workflow service rules and failure cases in isolation. |

### Python tests

| File in `ai-service/tests/` | Purpose |
| --- | --- |
| [`test_api.py`](../ai-service/tests/test_api.py) | Checks endpoints, request validation, provider behavior and failure responses. |
| [`test_evaluation.py`](../ai-service/tests/test_evaluation.py) | Tests the scoring logic used by the evaluation script. |
| [`test_local_speech.py`](../ai-service/tests/test_local_speech.py) | Tests audio handling and the local speech implementation. |

### Evaluation datasets

| File in `ai-service/tests/fixtures/` | Purpose |
| --- | --- |
| [`reports.csv`](../ai-service/tests/fixtures/reports.csv) | Baseline reports with incident IDs, category labels, titles and descriptions. |
| [`reports_holdout.csv`](../ai-service/tests/fixtures/reports_holdout.csv) | Separate incidents for checking performance beyond the original examples. |
| [`reports_acceptance.csv`](../ai-service/tests/fixtures/reports_acceptance.csv) | Additional labeled examples for checking classification and embedding quality. |
| [`reports_classifier_check.csv`](../ai-service/tests/fixtures/reports_classifier_check.csv) | Independent category prediction cases. |
| [`reports_duplicate_check.csv`](../ai-service/tests/fixtures/reports_duplicate_check.csv) | Example pairs and distinct incidents for checking duplicate detection. |
| [`reports_duplicate_holdout.csv`](../ai-service/tests/fixtures/reports_duplicate_holdout.csv) | Separate set for measuring duplicate matches on different incidents. |
| [`draft_cases.json`](../ai-service/tests/fixtures/draft_cases.json) | Baseline proposal drafting examples. |
| [`draft_acceptance.json`](../ai-service/tests/fixtures/draft_acceptance.json) | Additional cases for evaluating the local proposal drafter. |
| [`audio.csv`](../ai-service/tests/fixtures/audio.csv) | Maps the first three recordings to their language and expected words. |
| [`audio_acceptance.csv`](../ai-service/tests/fixtures/audio_acceptance.csv) | Maps the eight acceptance clips to their expected English transcripts. |

### Sample audio clips

| File in `ai-service/tests/fixtures/audio/` | Purpose |
| --- | --- |
| [`clinic.wav`](../ai-service/tests/fixtures/audio/clinic.wav) | Clinic insulin shortage sample. |
| [`school.wav`](../ai-service/tests/fixtures/audio/school.wav) | Leaking school roof sample. |
| [`water.wav`](../ai-service/tests/fixtures/audio/water.wav) | Village tap water shortage sample. |
| [`acceptance-01.wav`](../ai-service/tests/fixtures/audio/acceptance-01.wav) | Drain overflowing near a market. |
| [`acceptance-02.wav`](../ai-service/tests/fixtures/audio/acceptance-02.wav) | Failed bulbs in an evening classroom. |
| [`acceptance-03.wav`](../ai-service/tests/fixtures/audio/acceptance-03.wav) | Inconsistent weighing scale readings. |
| [`acceptance-04.wav`](../ai-service/tests/fixtures/audio/acceptance-04.wav) | Limited access to blood tests. |
| [`acceptance-05.wav`](../ai-service/tests/fixtures/audio/acceptance-05.wav) | Three street lamps out after a storm. Used for the Ranchi walkthrough. |
| [`acceptance-06.wav`](../ai-service/tests/fixtures/audio/acceptance-06.wav) | Damage to tomato seedlings. |
| [`acceptance-07.wav`](../ai-service/tests/fixtures/audio/acceptance-07.wav) | Blocked library entrance ramp. |
| [`acceptance-08.wav`](../ai-service/tests/fixtures/audio/acceptance-08.wav) | Missing pension application receipts. |

## Local files

These entries depend on the machine and may be absent in a fresh checkout. Installed libraries, compiled output, caches, model weights, uploads and Git internals are grouped by purpose. Local settings can contain private values.

| Path | What belongs there |
| --- | --- |
| `.git/` | Git history, branches, staging state and local exclusion rules. |
| `.DS_Store` | macOS Finder metadata, sometimes present in several folders. |
| `frontend/.env.development.local` | Local Vite development overrides. Values exposed to browser code should be treated as public. |
| `frontend/node_modules/` | Packages installed by npm. |
| `frontend/dist/` | Built web application produced by Vite. |
| `frontend/test-results/`, `frontend/playwright-report/` | Browser test outputs such as screenshots, traces and reports. A new run can replace older results. |
| `core-platform/config/` | Optional external Spring configuration directory, empty in this checkout. |
| `core-platform/email-dev.local.properties` | Private local mail configuration for development. |
| `core-platform/target/` | Maven output including compiled classes, packaged application and test reports. |
| `core-platform/uploads/` | Local citizen media. Treat these files as private application data. |
| `ai-service/.venv/` | Local Python interpreter, installed packages and executables. |
| `ai-service/.venv/models/` | Downloaded model weights and tokenizer files. The selected provider and paths determine which files are used. |
| `ai-service/sih_ai_service.egg-info/` | Python package installation metadata. |
| `ai-service/.pytest_cache/`, `__pycache__/` | Pytest state and Python bytecode caches in the service, tests or scripts. |

[Back to the walkthrough](#follow-one-report) · [Setup and run commands](../README.md#run-locally)
