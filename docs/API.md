# API contract (Alpha V0.1)

All endpoints are same-origin. Authenticated endpoints use the HttpOnly `tqi_session` cookie. All JSON responses are `application/json`; all timestamps are ISO-8601 UTC.

## Authentication

### `POST /api/auth/register`

```json
{"email":"owner@example.com","password":"at-least-12-characters","organizationName":"Example Travel Studio"}
```

Creates one user, one organization, an OWNER membership and a seven-day session. Registration is open in this alpha; add invitation/verification controls before public use.

### `POST /api/auth/login`

```json
{"email":"owner@example.com","password":"at-least-12-characters"}
```

### `GET /api/auth/me` and `POST /api/auth/logout`

Returns the user/workspace or clears the current session.

## Cases

### `POST /api/cases`

```json
{
  "title":"Rome hotel quote review",
  "destination":"Rome, Italy",
  "check_in":"2027-04-12",
  "check_out":"2027-04-17",
  "rooms":1,
  "guests":2,
  "currency":"EUR",
  "breakfast":"preferred",
  "cancellation":"flexible"
}
```

### `PATCH /api/cases/:caseId`

Accepts any subset of the case fields. A real change increases the case revision and makes prior comparison/approval results stale.

## Source upload and AI extraction

### `POST /api/cases/:caseId/sources` (multipart/form-data)

Fields:
- `file`: one file, max 10 MiB by default.
- `processConsent=true`: explicit permission to process and send file content to the configured AI provider.
- `redactionConfirmed=true`: uploader confirms minimization/redaction was considered.
- `retentionConsent=true|false`: whether the original file may be retained in the organization's R2 bucket.

Accepted extensions: `.pdf`, `.xlsx`, `.xls`, `.csv`, `.txt`, `.docx`.

AI extraction creates an offer and field records in draft review state. The model is not allowed to mark fields as confirmed. Without retention consent, the original binary is not stored in R2; only source metadata and extracted information/evidence snippets remain in D1. With retention consent, the object is stored in the organization's R2 prefix.

## Human review

### `PATCH /api/cases/:caseId/fields/:fieldId`

Confirm an AI-proposed field only if its evidence location and quotation exist:

```json
{"status":"CONFIRMED"}
```

Revise a field only with a new value and evidence:

```json
{
  "status":"REVISED",
  "value":"EUR 12.50 per person per night",
  "reason":"The model omitted the second line of the hotel terms.",
  "evidence_location":"Page 2, Local charges paragraph",
  "evidence_quote":"City tax is EUR 12.50 per person per night."
}
```

Every field change increases the case revision and invalidates prior comparison and approval.

## Comparison, cost and approval

- `POST /api/cases/:caseId/compare` recomputes condition equivalence using case requirements and offer conditions. It does not rank prices across non-equivalent offers.
- `GET /api/cases/:caseId/cost` returns deterministic cost calculations. Refundable deposit is reported separately. Unknown mandatory fees are not zero.
- `POST /api/cases/:caseId/approval` accepts `APPROVED`, `APPROVED_WITH_EXCEPTIONS` or `REJECTED` with `note`. A clean approval requires a current comparison, all critical fields resolved and all offer costs complete. Exception approval requires a meaningful note and a current usable comparison. Rejection requires a reason but remains available even when comparison data is insufficient or offers are not comparable.
- `GET /api/cases/:caseId/export?format=json|csv` returns a snapshot. Raw uploaded binary is not included.

## Common errors

- `UNAUTHENTICATED` 401
- `ORIGIN_NOT_ALLOWED` 403
- `CASE_NOT_FOUND` 404
- `PROCESSING_CONSENT_REQUIRED` 403
- `REDACTION_CONFIRMATION_REQUIRED` 400
- `UNSUPPORTED_FILE_TYPE` 415
- `FILE_SIZE_INVALID` 413
- `AI_NOT_CONFIGURED` 503
- `AI_PROVIDER_ERROR_*` 502
- `COMPARISON_STALE` 409
- `CRITICAL_FIELDS_UNRESOLVED` 409
- `COSTS_INCOMPLETE` 409

## Itemized fee review

### `PATCH /api/cases/:caseId/fees/:feeId`

Confirm an AI-proposed fee only when its original evidence location and quotation are present:

```json
{"status":"CONFIRMED"}
```

Or revise the fee from an evidenced source passage:

```json
{
  "status":"REVISED",
  "pricing_status":"KNOWN",
  "amount":9.5,
  "currency":"EUR",
  "charge_basis":"PER_PERSON_PER_NIGHT",
  "mandatory":true,
  "reason":"The quote lists the city tax separately.",
  "evidence_location":"Page 2, local charges",
  "evidence_quote":"City tax is EUR 9.50 per person per night and is payable at the property."
}
```

Supported calculation bases are `PER_STAY`, `PER_ROOM_PER_NIGHT`, `PER_PERSON` and `PER_PERSON_PER_NIGHT`. The fee is never included in cost totals until its review status is `CONFIRMED` or `REVISED`, its currency matches a human-verified quote currency, and its basis can be calculated from the case requirements. `INCLUDED` means the amount is already included in the base quote and is not added again. A refundable deposit is not treated as an economic cost.
