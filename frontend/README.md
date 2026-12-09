# Frontend

React, TypeScript and Vite with a shared responsive layout. From this directory:

```sh
npm run dev
npm run build
npm test
```

Install dependencies with `npm ci`. Copy `.env.example` to `.env.local` to override
`VITE_API_URL` (default `http://localhost:8080`, without `/api`). Restart Vite after
changing it. Spring dev CORS permits localhost:5173; configure
`CORS_ALLOWED_ORIGINS` if using another origin. The Vite development server handles
page-route fallback; production static hosting must also serve index.html for page URLs.

Login requests an OTP, then verifies it. Citizen registration also requests an OTP.
In dev, read the OTP in the core service console. Tokens and their backend expiry
are kept in sessionStorage; reload fetches `/api/users/me` to discover the role.
Expiry and HTTP 401 clear authentication. No role is trusted from browser storage.

Login/register, landing, explorer and challenge
detail, citizen submission, my challenges, notifications, admin, university, industry and government pages are implemented. Navigation shows public and permitted
role pages. Dynamic challenge, university and project URLs require real IDs; no
fictional links are supplied. Project guards allow the four controller reader roles;
the backend still enforces university ownership and industry visibility.
Notifications poll immediately and every 60 seconds while authenticated, traversing
all pages to count unread items; the API has no dedicated unread-count endpoint.

## Contract audit

`src/api.ts` and `src/types.ts` follow AuthController, CurrentUserController,
PlannedApiController/Service, ChallengeController/Service/Input,
AdminMatchingController, MatchingService, DuplicateService,
CollaborationController/Service, NotificationController and AnalyticsController/Service.
Errors follow ApiErrors and ApiExceptionHandler, including the optional
`fieldErrors: [{field, message}]` array. Non-JSON HTTP failures get a status-based
message. Network failures remain Error objects handled by the shared display.

The public page `/universities/:id/departments` uses API
`/api/organizations/:id/departments`. Challenge detail fields are flat, plus timeline
and allowedTransitions. API wrappers also include provisioning, confirm-fixed and
the industry matched-problems alias. The public faculty DTO omits email. The owning university receives editable email fields from GET `/api/university/departments`.

Vitest covers backend errors, bearer headers, multipart requests, 401/403 behavior,
storage restoration, automatic expiry and all 25 role/guard combinations, plus
anonymous and loading cases.

## Public pages

The landing page requests the five most recent public reports (backend sorts by
createdAt descending). Explorer filters and page are stored in the URL; applying
filters resets pagination. Public results show district labels; exact report coordinates are restricted by the API.

Challenge detail displays public DTO fields and a chronological lifecycle timeline.
Buttons come exclusively from allowedTransitions. Assignment, project creation and
pledging use their dedicated resource APIs; other actions use transitions with
reason/category/impactSummary as appropriate. University acceptance and persisted
prototype evidence remain backend prerequisites. Forms display backend errors,
including 403 and 409. Industry users can pledge through the linked project ID returned on an authorized challenge detail.

Citizen ownership is checked through all pages of /users/me/challenges because the
public response deliberately has no submitter ID. Confirm fixed appears only for a
verified owner at DEPLOYED or IMPACT_EVALUATED who has not already confirmed.

## Citizen pages

`/submit` accepts problem details, a Leaflet click location, browser geolocation or
manual coordinates, and optional photo/audio attachments. The existing API wrapper
sends the JSON `challenge` part with `photo` and `audio` file parts when attachments
are present. Validation mirrors ChallengeInput and attachment media types, including
Spring's default 1 MiB per-file upload limit. Photos can be PNG, JPEG, WebP or GIF; audio can be WAV, WebM, Ogg, MP3 or M4A. Success shows aiStatus and a detail link.

Submission checks the backend's title limit of 255 characters, description limit of 10,000, and combined title + space + description limit of 10,000 after trimming. An over-limit report remains in the form for correction; saved report text is never shortened for AI enrichment.

Voice notes can be uploaded or recorded with MediaRecorder. Recording and geolocation
require browser permission and a secure context (HTTPS or localhost); unsupported or
denied access shows a message and leaves manual entry available. Stopping recording
or leaving the page releases microphone tracks. Transcription sends base64 audio,
its MIME type and language `en`, enforcing the endpoint's 1 MiB limit. Returned text
fills the editable description; MANUAL_ENTRY displays the backend message and
preserves typed text. Selected audio is also attached on submission; it can be removed.

`/my-challenges` paginates the citizen's own reports, showing status, rejection reason
when REJECTED, and detail links. `/notifications` is available to all authenticated
roles, paginates their notifications and marks unread items read. Successful reads
refresh the shared unread badge.

## Admin pages

`/admin/validation` and `/admin/allocation` provide paginated moderation, allocation
and overdue queue tabs, with the selected queue in the URL. Each report shows its
AI suggestion, confidence and moderation reason. Unallocated reports support category
confirmation/editing, duplicate candidates with similarity/distance, explicit merging
into a selected original, validation, categorization and rejection with a nonblank
reason. Controls follow the backend state table; server errors remain authoritative.

Categorized reports can load ranked universities with scores and reasons, select any
ranked result or enter another university UUID, then assign. Overdue assignments can
be recalled into allocation. Mutations show success or backend errors and refresh the
queue, returning to a previous page if the current page becomes empty.

`/admin/accounts` provisions UNIVERSITY, INDUSTRY and GOVERNMENT accounts with name,
phone and an organization selected by name. The admin-only, paginated `/api/admin/organizations?type=…` directory lists organizations for the chosen role. The server verifies that type when creating the account.

## University pages

`/university/inbox` provides paginated assignments with All, PENDING, ACCEPTED and
DECLINED filters, response deadlines and an overdue marker. Pending assignments
can be accepted or declined with a nonblank reason; overdue response controls are
disabled. Accepted assignments without a project expose the proposal editor,
generate-draft button and project creation. Generated and template-fallback results
always carry a DRAFT notice requiring team review, regardless of the API draft flag.
Draft failures preserve typed text; successful creation opens the project workspace.

`/universities/:id/departments` publicly groups faculty by department and displays
IDs for team selection. UNIVERSITY users can replace a department's faculty, add
profiles and remove unreferenced profiles. The inbox links to the university identified by `organizationId` in `/api/users/me`. Only its own department page loads private faculty fields from `/api/university/departments` and enables editing. Saving replaces the complete department list and preserves profile IDs. A 409 for referenced faculty retains the edits.

`/projects/:id` shows project/proposal/team details and milestone progress/outcomes.
University readers can edit the proposal and impact summary, replace team members
using faculty IDs and LEAD/MEMBER roles, and add/update milestones. COMPLETED
milestones require an outcome. Other reader roles see details without university
editors. Lifecycle buttons use the challenge's allowedTransitions and the existing
shared action form; successful transitions refresh the project and allowlist.

The proposal draft endpoint accepts an accepted assignment or an existing project owned by the signed-in university. In the workspace, generating a draft changes only the editor text. Discard restores the saved proposal. Save proposal persists the reviewed text.

## Industry and government pages

`/industry` paginates support-facing project discovery and the signed-in industry's
own organization pledges independently. Discovery divides the current result page
into projects awaiting their first pledge (PROPOSAL_CREATED) and projects already
supported by industry (INDUSTRY_CONNECTED and later states); both groups can receive
support. The own-pledges table links to projects supported by this organization.
Project links open `/projects/:id`, showing the industry-facing ID, university,
status, impact summary and milestone progress/outcomes. Proposal/team details and
university editing controls are hidden for industry readers, matching the API view.

The project pledge form offers FUNDING, IN_KIND and MENTORSHIP. Funding requires a
positive amount with at most two decimal places and a three-letter uppercase
currency; every type requires a nonblank description. Non-funding payloads omit
amount/currency even after switching from funding. Successful pledges refresh the
project and link back to the own-pledges list. Backend errors retain entered fields;
a refresh error after a successful pledge explicitly reports that it was recorded.

`/government` uses `/api/government/analytics` for status/category/district counts,
university assignment counts, industry/type pledge counts, funding per currency,
open/resolved/rejected totals, unique incidents and completed lifecycle-stage
average seconds/sample counts. Recharts bar charts show status and category counts,
including empty data; matching HTML tables retain accessible values. District rows
sort by descending report count with alphabetical tie-breaking. Charts use their
required dimensions and default rendering.

District incident counts exclude merged duplicates and credit an incident to its original report’s district. Report counts include every submission. Status, category (including UNCATEGORIZED), and district counts link to filtered reports. Industry counts display organization names. The paginated government directory uses `/api/government/projects` to link to project workspaces.

Government project readers can run PILOT, DEPLOYED and IMPACT_EVALUATED only when
returned by the challenge's allowedTransitions. The shared action form submits the
required reason or impact summary, displays backend errors and refreshes project
status and available actions. The API remains authoritative for lifecycle guards.

## Live browser tests

The normal `e2e` script also includes `clarification.spec.ts`: an admin asks about a uniquely titled citizen report, the citizen answers from My challenges, and the admin reads the answer and validates the report. Private history remains readable after validation. The sponsor and voice-note journeys bring the normal suite to seven tests across five specs.

Playwright uses installed Chromium, one worker and real UI/API calls. Start the
mock AI and dev core yourself using the root README commands (core output must
be written to `/tmp/sih-core.log`), then start Vite in a separate terminal:

```sh
cd frontend
npm run dev -- --host localhost --port 5173 --strictPort
```

From another terminal, at the repository root:

```sh
cd frontend
SIH_CORE_LOG=/tmp/sih-core.log npm run e2e
# Optional frontend origin override:
E2E_BASE_URL=http://localhost:5173 SIH_CORE_LOG=/tmp/sih-core.log npm run e2e
```

The suite does not start or stop services. `E2E_BASE_URL` defaults to
`http://localhost:5173`; the frontend's `VITE_API_URL` must point to your running
core (default `http://localhost:8080`), with its origin allowed by core CORS.
Use the dev seeds: citizen `9000000000`, admin `9000000001`, university
`9000000002` (University 1), industry `9000000003`, government `9000000004`.
The login helper requests OTP through the UI and polls only log bytes appended
after that request, taking the newest matching six-digit code. `SIH_CORE_LOG`
defaults to `/tmp/sih-core.log` and must be readable from the test process.
Do not rotate/truncate the log or log in to these accounts concurrently with tests.
No tokens are printed or saved to a reusable authentication file.

`gumla.spec.ts` submits two reports with the same unique timestamp-suffixed title
and identical description, at nearby coordinates entered through the UI. It
finds that run's title across paginated lists and uses the submission links to
distinguish the duplicate from the original. It merges into the original,
checks 10 affected people, selects University 1 regardless of rank, reviews and
saves a DRAFT proposal, builds a two-faculty team using IDs from the department
page, completes a prototype milestone, pledges INR 50,000, moves to PROTOTYPE
(the prerequisite for PILOT), approves PILOT with a reason, and checks all eight
lifecycle events in order. Acceptance changes the assignment response without
adding a lifecycle event. `permissions.spec.ts` checks wrong-role/anonymous
redirects and the actual backend error message for a deliberately wrong OTP.
Earlier records are retained; tests use unique titles and UI IDs rather than
assuming empty queues or fixed organization/project IDs.

To test fallback, stop **only AI** with Ctrl-C in its terminal and leave core and
Vite running. From the repository root, run:

```sh
cd frontend
E2E_AI_DOWN=1 SIH_CORE_LOG=/tmp/sih-core.log npm run e2e:fallback
```

The fallback test skips unless `E2E_AI_DOWN=1`; it requires a real outage and
asserts MANUAL_REVIEW on successful citizen submission and the same report in
admin moderation with no fabricated AI suggestion. Restart AI using the root
README command afterward. Normal tests and fallback are separate npm scripts.
Failures retain a trace and screenshot under `frontend/test-results/`; successful
tests retain neither. The tests have no `webServer` configuration, API mocks,
database writes outside the UI, or fixed OTPs.

Offline checks remain separate:

```sh
cd frontend
npm run lint
npm run build
npx vitest run
```

## Next-action guidance

Challenge detail, My challenges, university inbox and project workspace display the backend's `nextAction`: nullable `responsibleRole`, `instruction`, and nullable ISO `deadline`. Detail, own-challenges and inbox responses supply it; the workspace reuses its existing detail request. Guidance describes the responsible role to all readers, while existing controls and API guards determine who can act.

Pending assignments ask the university to accept/decline until the response deadline, then ask admin to review and recall/reassign. Accepted assignments ask for proposal preparation without an action deadline, even after the old response deadline. Merged reports and terminal states explain why there is no next lifecycle step. Deadlines refresh on existing page loads/mutations; no countdown or extra polling is added. If a workspace lifecycle reload fails after saving, the project stays readable and stale guidance/actions are removed until retry succeeds.

## Private clarification

Admins can open a private panel from moderation or challenge detail to request missing information and read history. The original citizen sees a reply-needed marker and private next-action guidance in My challenges, opens the panel and sends an answer. Public detail and other roles do not offer or load the exchange. My challenges has a manual refresh control to discover newly requested details.

| API | Contract |
| --- | --- |
| GET `/api/challenges/{id}/clarifications?page=0&size=20` | ADMIN or original CITIZEN. `{canRequest, history}` contains paginated entries `{id, question, askedAt, reply, repliedAt, canReply}`. |
| POST `/api/admin/challenges/{id}/clarifications` | ADMIN. `{question}` creates an entry (201), with 1–2,000 characters after trimming. |
| POST `/api/challenges/{id}/clarifications/{clarificationId}/reply` | Original CITIZEN. `{reply}` records its first answer (200), with 1–5,000 characters after trimming. |

Request/reply actions require a submitted, unmerged report. One unanswered question is allowed at a time; answered pairs are immutable and a follow-up creates a new entry. Validation, rejection and merge still work without a reply. After progression/merge, the original owner and admins can read history but cannot write. Exchanges never move to another report or its citizen. API guards remain authoritative when a stale page offers an action.

Only private own-challenges/admin-review DTOs add `clarificationPending`; the owner-only next action asks the citizen to reply while pending. Question/reply text is excluded from public DTOs and notification messages. In-app notices target the submitting citizen on a question and active admins on an answer. No AI, SMS/email or extra polling is used.

Failed writes preserve typed text. A successful write followed by failed history/parent refresh is labelled saved and offers reload with submission controls removed, preventing accidental repeats.

## Sponsor-backed university pilot

1. In Admin allocation, open a categorized report and choose **Invite a university and sponsor**. Select both organizations by name.
2. In the university inbox, open **View sponsor pilots**, choose a faculty lead, and submit an approach, an INR estimate and the faculty minutes spent preparing it.
3. In the industry dashboard, open **View sponsor pilots**. Commit all or part of the estimate with a reason, or decline. Only the invited university can accept a smaller offer and record the revised scope.
4. In admin sponsor pilots, assign the approved case to the invited university. The university accepts through its existing inbox, saves its detailed proposal and records the time spent. The project starts with the selected faculty lead.
5. The sponsor confirms funding on its pilot card. Refresh the organization's pledge list to see the resulting funding pledge. Subsequent support uses the ordinary pledge form.

The sponsor can withdraw an offer before project creation. A closed assignment requires recall before the admin releases the report for ordinary allocation. After project creation the participants handle any change to their agreement directly. The application records a commitment; payment and receipt are separate.

The private inbox uses `GET /api/sponsor-pilots` with pagination. Actions use `POST /api/sponsor-pilots/{challengeId}`. The normal browser suite includes the synthetic pilot journey.

## Pledge delivery and receipt

In the industry dashboard, each owned pledge shows promised, reported delivered and acknowledged received figures. Choose an increment, review it in the displayed unit and confirm the delivery. For a description-only pledge, first set its promised quantity and unit. This measure can be set once.

In the university project workspace, open **Refresh pledge fulfillment**, then **View installment history**. Record a receipt against a specific delivery. Several receipts may acknowledge one delivery in parts, up to its reported value. Government opens the same project summary to compare all three figures and outstanding balances.

Funding inherits the pledge currency. Equipment and other support use the recorded physical unit. Records use authenticated actors, server timestamps and exact decimals. A retry within the form reuses its submission key. Submitted entries remain in the history.

The API exposes project pledge summaries at `GET /api/projects/{id}/pledges`, history at `GET /api/pledges/{id}/entries`, one-time measurement at `PUT /api/pledges/{id}/measure`, deliveries at `POST /api/pledges/{id}/deliveries` and receipts at `POST /api/pledges/{id}/deliveries/{deliveryId}/receipts`. Both write forms send a UUID submissionKey and a positive decimal value.

## Ordinary pledge retries

Both the project pledge form and the challenge-detail support action send a UUID `submissionKey` with each ordinary pledge. If the POST response is lost, retrying from the same form sends the same key. After the API confirms a saved pledge, the project form uses a new key for a new pledge. If challenge-detail refresh fails after saving, its action form blocks another write and offers **Refresh status**. The backend returns the original pledge with HTTP 200 for an identical retry; changed values with that key return 409. Existing sponsor-pilot confirmation uses its separate action.

## Unresolved issues after deployment

The original citizen opens **Issue follow-up** from My challenges or a deployed/impact-evaluated challenge detail. **Report issue persists or recurred** saves a private explanation. A dated Confirm fixed remains a historical observation, and the citizen can report a later recurrence even after confirming it. Only one report can await government review per challenge.

Government opens **Issue reports awaiting government review** on its dashboard, follows the challenge link, opens **Issue follow-up** and records a review note. The original citizen receives an in-app notice and can read the note in the same panel. After review, another report can be appended. Admins have read access; other citizens, universities, industries and anonymous readers cannot read the exchange.

Government review records follow-up; it does not certify a repair or reopen the lifecycle. Deployment/impact states and dashboard counts remain based on the existing lifecycle. Earlier confirmations, proposals, support and feedback remain intact. Active government accounts share the queue; no district reviewer assignment is introduced.

| API | Contract |
| --- | --- |
| GET `/api/challenges/{id}/follow-ups?page=0&size=20` | Original citizen, admin or government. `{canReport, history}` with entries `{id, explanation, reportedAt, reviewNote, reviewedAt, canReview}`. |
| POST `/api/challenges/{id}/follow-ups` | Original citizen. `{explanation, submissionKey}`; first save returns 201, identical retry returns 200, conflicting reuse or a second pending report returns 409. |
| POST `/api/challenges/{id}/follow-ups/{followUpId}/review` | Government. `{reviewNote}` saves its first review; a competing/repeated review returns 409. |
| GET `/api/government/follow-ups?page=0&size=20` | Government-only paginated pending list with challenge links, district and report date. |

Both texts require 1–5,000 characters after trimming. Submitted reports/reviews are immutable. Failed sends retain input, report retries reuse their UUID, and a saved write with failed refresh is labelled saved and offers reload. Public DTOs contain no follow-up text or pending flag; only My challenges adds `followUpPending`. Notices omit private text.

## Voice-note duration and reviewed transcripts

Public report lists and challenge detail show any public recording, its duration and any published transcript. Owners can load their private recordings through authenticated downloads. Duration comes from media metadata. For recordings without a finite header duration the browser can decode the attachment or use the elapsed time at the end of playback. An unreadable recording shows “Unavailable”. The same display is used in moderation and the university inbox.

The original citizen opens the challenge detail, listens, and types a transcript or chooses **Generate transcript draft**. Generation uses the existing English transcription service and its manual-entry fallback. **Publish transcript** makes the reviewed text public. Edits stay in the editor until publication. The citizen can later publish a correction. The description and original audio are preserved.

`PUT /api/challenges/{id}/transcript` accepts `{text, previous}` and returns the updated challenge. Send the last published text in `previous`, or null for first publication. Text must be nonblank and at most 5,000 characters. A stale edit returns 409. The normal Chromium suite includes a one-second WAV playback and publication journey.

## Citizen publication and moderation

The submission preview shows the title, description, district, affected count and recording choice visitors will see after moderator validation. The explorer filters public reports by district, category and status. It uses district labels for location. The submission map still supports selecting a location, and coordinates entered manually or supplied by geolocation stay out of automatic tile requests.

The recording starts private. The citizen can opt in during submission or choose **Publish recording** on their report, then use **Withdraw public recording** at any time. **Publish transcript** shares reviewed text separately, including when the recording is private. Private playback uses an authenticated download in the current browser tab. The public player and direct download both enforce the current publication state, including on byte-range requests.

From **My challenges**, citizens can send a private correction or withdrawal request. The **Publication** tab in the admin validation queue lists pending requests, including requests about progressed or merged reports. Admins record a reason for their decision. From report detail admins can also hide sensitive public text, audio or transcripts directly. Moderators can contact the citizen and record how they handled a correction. A visibility decision retains the source report and existing workflow history. Report, media and backup retention periods are awaiting institutional approval.

| API | Contract |
| --- | --- |
| `POST /api/challenges` | Optional `publishAudio` boolean for a multipart request with audio. Default is private. |
| `PUT /api/challenges/{id}/audio-publication` | Owner sends `{publish}`. The response describes the current choice and whether the recording is public. |
| `GET /api/challenges/{id}/publication` | Paginated private request and decision history for the owner or admin. |
| `POST /api/challenges/{id}/publication` | Owner sends `{type, explanation}`. Type is `CORRECTION` or `WITHDRAWAL`. There can be one pending request per report. |
| `POST /api/admin/challenges/{id}/publication` | Admin sends `{requestId?, decision, reason}`. Can hide the report, recording or transcript, or close an existing request with its visibility intact. The decision records the moderator and time. |

V12 makes legacy recordings private until the owner opts in. An existing, explicitly published transcript stays visible if its report is public.
