# Security and privacy notes — pre-pilot checklist

## Implemented in this alpha

- Session tokens are random, HttpOnly, SameSite=Lax cookies; only a SHA-256 token digest is stored in D1.
- Passwords are processed using PBKDF2-HMAC-SHA256 with a per-user random salt (600,000 iterations).
- API resources are queried by organization ID as well as resource ID.
- Mutating API endpoints check the `Origin` header when present.
- Uploaded originals are stored in R2 only when retention consent is explicitly checked.
- The browser is told that document content is sent to the configured AI provider for processing.
- Uploaded files are constrained by extension and size. Raw file bytes are never included in JSON/CSV export.
- AI-generated fields remain pending/unknown until a human confirms them.

## Required before real customer data

1. Obtain legal/privacy review for controller/processor roles, DPA, cross-border transfers, retention schedule and subprocessor terms.
2. Add email verification, secure password reset and an abuse-resistant registration process.
3. Add login rate limiting and endpoint-level rate limits; do not rely on Worker process memory for distributed limits.
4. Add request size enforcement at the edge, malware scanning/quarantine, MIME/signature validation and stricter document parsing limits.
5. Add role-based access enforcement for each write operation (currently all signed-in organization members share the same effective access; the initial registration creates one OWNER and there is no invite flow).
6. Add audit-log retention controls, deletion jobs, account deletion and export/delete request workflows.
7. Add CSP, CSRF threat-model review, dependency scanning, secrets rotation and security monitoring.
8. Confirm the AI provider's data-use, retention, region and processing settings; do not assume that customer consent alone is sufficient.
9. Add staging and production separation, backup/restore drills and external penetration testing.
10. Establish a manual-review SLA and an error escalation process. Never use AI output alone to issue customer-facing final totals.

This file is an engineering checklist, not legal advice or a security certification.
