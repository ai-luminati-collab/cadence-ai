# Blanc chat build report

## Review milestone · 11 December 2026

Three interactive lab directions cover the nine moments using Little Stack, a fictional Pune sandwich shop. The calendar expands in chat. The picture pitch progresses to a finished status. Captions can be edited and undone. The mock job can finish, a suggested reply fills the composer by tap or Tab, and the Connectors tab appears in the workspace menu.

The branch `blanc-chat` starts from `v1/integration` at `114211b`. It lives in a separate local checkout. The source checkout and shared database were left untouched. The preview uses local state and one generated product fixture. It has no backend API calls.

| Evidence | Result |
| --- | --- |
| Baseline and post-change `npm run test:v2` | 463 passed in each run. Loopback sockets were required by local HTTP fixture tests in the baseline. |
| `eslint src/app/lab/chat-options`, `tsc --noEmit --incremental false` | Passed. |
| Chrome desktop and mobile | 75 screenshots cover all nine moments in all directions plus expanded and mobile menu states. Checked calendar dates, approval transition, caption save and undo, Tab fill, connectors, named landmarks and controls, visible images, 44 px main action heights and horizontal overflow. |
| Provider usage | Zero calls through Blanc’s text, picture or Apify integrations. One imagegen call produced the shared synthetic fixture. Blanc incurred no recorded provider cost for the previews. |
| Scope review | Production work remains pending UI selection and technical-plan approval. The existing calendar read behavior needs a separate compatibility decision before enabling chat writes on a legacy-calendar brand. |

The design-principles skill set the reading hierarchy and distinct layout of the three options. The imagegen skill supplied the single mock photo. The bundled Next.js 16 route, client-component and CSS guides informed the isolated implementation. The requested global skill installs and phase-specific reviews are pending.

Changed files are under `src/app/lab/chat-options/`, `public/lab/chat-options/` and the review materials under `briefs/`. The [direction write-up](sol-ui-options.md), [screenshots](sol-ui-options/) and [technical plan](sol-technical-plan.md) carry the implementation evidence.

## Checklist

| Item | Status | Evidence or remaining work |
| --- | --- | --- |
| C1 Skills | Partial | Two installed skills used and sourced in the technical plan. The global imports and missing skills remain pending. |
| C2 Three directions and selection | Partial | A, B and C implemented with desktop and mobile evidence. Yash’s pick is pending. |
| C3 Technical approval | Partial | Proposed schema, rollout and migration review are in the technical plan. Approval is pending. |
| C4 Searchable saved thread | Partial | Demo navigates its fixture by search. Persistence and event rows are pending. |
| C5 Live records on cards | Pending | All demo cards are fixture-backed. Polling and persisted references are proposed. |
| C6 Shared provider contract | Pending | Shape and provider path are documented. Live adapters and contract tests are pending. |
| C7 40-message routing | Pending | Routing categories and evaluation gates are proposed. No measured scores. |
| C8 Onboarding | Partial | Demo question, multi-select chips and reference photo. Voice, saved progress, factual reads and latency still need implementation and testing. |
| C9 Editable brand kit | Partial | Demo edits the voice field. Shared kit persistence and downstream consumers are pending. |
| C10 Picker or placeholder | Pending | Demo shows a product-photo reference. The production style-picker slot is still pending. |
| C11 First three posts | Partial | Three concepts appear in a demo state. Batch approvals and generation are pending. |
| C12 Monthly approvals | Partial | Calendar and expanded month are interactive demos. Planning and approval persistence are pending. |
| C13 Grounded Claude copy | Pending | Preview captions are written fixtures. |
| C14 Picture flow | Partial | Concept and approval precede the demo’s finished status. Reference submission, visual checks, fallback, and billing gates are pending. |
| C15 Claude-generated layouts | Partial | The preview shows an HTML/CSS WhatsApp status mock. Claude design, PNG outputs and checks are pending. |
| C16 Learning and Undo | Partial | Demo caption change and Undo work. Classifier, Claude judgment, and belief writes are pending. |
| C17 Suggested replies | Partial | Tested a fixture suggestion with Tab. Provider selection and context integration are pending. |
| C18 Journey and connectors | Partial | Connector entry and demo connection state work. Journey persistence and live connector are pending. |
| C19 Scheduled messages | Partial | Morning note fixture. Scheduler integration and daily deduplication are pending. |
| C20 Claude planning and reports | Pending | Provider preferences documented. |
| C21 Provider fallbacks | Pending | Fallback matrix documented. Failure tests and live verification are pending. |
| C22 Cost caps and usage | Pending | Reservation scheme and pilot estimates proposed. |
| C23 Bugs 1–5 | Pending | Reproduction paths inspected and remediation proposed. |
| C24 Legacy app and per-brand mode | Partial | Baseline and post-change suite match. Feature flag and test-brand rollout are pending. |
| C25 Existing-brand post migration | Done for this milestone | Preview used no database or production endpoints. |
| C26 Test plan | Partial | Lab checks and baseline completed. Live provider and business tests are pending. |
| C27 Yash’s product test | Pending | Requires functional A–C phases and Yash’s review. |
