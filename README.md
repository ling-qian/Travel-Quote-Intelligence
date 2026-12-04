# Travel Quote Intelligence — Full-stack Alpha V0.1

This package upgrades the V0.2 HTML demonstration prototype into a real, single-Worker application baseline. The first implementation scope is **hotel supplier quote review only**.

## What is implemented

- Cloudflare Worker API (native Worker runtime; no framework dependency).
- D1 relational schema and first migration.
- R2 storage for original quote files **only when the uploader explicitly consents to retention**.
- Email/password registration and login with PBKDF2-SHA256 password hashing, opaque random session tokens, hashed session tokens in D1, and HttpOnly cookies.
- Organization-scoped data access for cases, sources, offers, fields, comparisons, approvals and audit events.
- PDF, XLSX, XLS, CSV, TXT and DOCX uploads sent to the configured OpenAI Responses API using `input_file`.
- Structured AI extraction into a strict JSON schema. Extracted fields are always `PENDING` or `UNKNOWN`; the model cannot make them `CONFIRMED`.
- Human evidence confirmation/revision for core fields and itemized fees, case revision invalidation, same-requirement comparison, deterministic cost calculation, approval/rejection and JSON/CSV export.
- Browser front end connected to the API with same-origin cookie authentication.

## What is not production-ready

- No email verification, password-reset flow, invitation flow or multi-member role administration.
- No production login rate limiting, CAPTCHA, billing, plan limits, alerting or formal incident response.
- No external security audit, penetration test or privacy/legal review.
- No background job queue; upload + AI extraction is synchronous and subject to request duration/file-size limits.
- No model-independent provider abstraction yet; current AI adapter uses the OpenAI Responses API.
- AI output and page/sheet citations are untrusted drafts. Human review is mandatory. The product does not establish real-time availability or final bookability.
- The first release handles hotels only; no flights, car rental, reservation, payment, exchange-rate conversion or tax advice.

Do not use this alpha with confidential or personal customer data until the required contracts, data-processing terms, access model and retention policy have been reviewed.

## Current verification boundary

- Backend/API code and the connected browser UI are included; this is no longer only the V0.2 static demo.
- Integration tests exercise registration, case persistence, file upload, mocked AI extraction, field/fee review, comparison, cost, approval, export, retained-file download and organization isolation.
- The current implementation is a hotel-only alpha. Do not treat it as production-ready or as a completed real-provider integration until the deployment checklist is passed.

## Local setup

Requirements: Node.js 22+ (the integration tests use the built-in `node:sqlite` module) and npm. A Cloudflare account is required only for remote resource creation/deployment. Wrangler 4.170.0 is pinned as a project dev dependency. This alpha package does not yet include a generated `package-lock.json`; after the first successful `npm install`, commit the generated lockfile and use `npm ci` for reproducible installs.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create the local secrets file:

   ```bash
   cp .dev.vars.example .dev.vars
   ```

   Add your OpenAI API key to `.dev.vars`. Do not commit this file.

3. The included D1 ID is a local-only UUID placeholder so Wrangler can create its local D1 namespace. Do not deploy with it. Apply the local D1 migration:

   ```bash
   npm run db:local
   ```

4. Start the local Worker:

   ```bash
   npm run dev
   ```

5. Open the local URL printed by Wrangler (normally `http://localhost:8787`). Register a new workspace.

Local D1 and R2 bindings are simulated by Wrangler. Local data does not alter remote Cloudflare resources. See Cloudflare's local-development guidance: https://developers.cloudflare.com/workers/local-development/ and D1 migrations: https://developers.cloudflare.com/d1/reference/migrations/.

## Cloudflare resources and deployment

1. Create dedicated staging D1 and R2 resources (not production resources for first verification):

   ```bash
   npx wrangler d1 create travel-quote-intelligence-dev
   npx wrangler r2 bucket create travel-quote-intelligence-files
   ```

2. Replace the local-only `database_id` in `wrangler.jsonc` with the staging D1 `database_id`, and change the configured D1 database name and R2 bucket name to the staging resources.
3. Check/adjust the D1 `database_name` and R2 `bucket_name`.
4. Apply the remote migration only after checking the exact database name and environment:

   ```bash
   npx wrangler d1 migrations apply TQI_DB --remote
   ```

5. Set the API key as a Worker secret:

   ```bash
   npx wrangler secret put OPENAI_API_KEY
   ```

6. Deploy:

   ```bash
   npm run deploy
   ```

Do not point local or staging commands at a production D1 database. Create separate staging and production resources before real customer trials.

## AI extraction

The Worker calls `POST https://api.openai.com/v1/responses` by default, using `input_file` for the supplied document and `text.format` with a strict JSON Schema. The default model is `gpt-4.1-mini`; set `OPENAI_MODEL` to a model available to your API project that supports file input and Structured Outputs.

OpenAI documentation:
- File inputs (PDF and spreadsheet support, Responses API): https://developers.openai.com/api/docs/guides/file-inputs
- Structured Outputs: https://developers.openai.com/api/docs/guides/structured-outputs

The model may omit or misread fields. Evidence locations and quotations are model-generated assertions until a user verifies them against the source. Never treat confidence scores as proof. OpenAI documents that non-PDF embedded images/charts are not extracted; spreadsheets are processed up to the first 1,000 rows per sheet. Convert image-heavy material to PDF and split oversized sheets before upload; verify no content was omitted.

## API overview

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET|POST /api/cases`
- `GET|PATCH|DELETE /api/cases/:caseId`
- `POST /api/cases/:caseId/sources` (multipart upload)
- `PATCH /api/cases/:caseId/fields/:fieldId`
- `PATCH /api/cases/:caseId/fees/:feeId`
- `POST /api/cases/:caseId/compare`
- `GET /api/cases/:caseId/cost`
- `POST /api/cases/:caseId/approval`
- `GET /api/cases/:caseId/export?format=json|csv`
- `GET /api/sources/:sourceId/file` (retained sources only)
- `GET /api/health`

See `docs/API.md` for request examples and error codes.

## Tests

Run:

```bash
npm test
npm run check
```

The included Node suite currently has 24 passing tests. It includes domain-rule tests, Worker route smoke tests, and an end-to-end Worker API flow using a D1-compatible adapter backed by Node SQLite, an in-memory R2 adapter, and a mocked OpenAI Responses API response. This verifies the real Worker handlers and API/database workflow, but it does **not** prove Wrangler local-runtime compatibility, real Cloudflare D1/R2 binding behavior, a live OpenAI model call, browser-based end-to-end behavior, or production security. Those remain explicit pre-pilot checks.
