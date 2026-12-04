# Local and staging verification checklist

## A. Local prerequisites

- [ ] Node.js 22+ and npm installed.
- [ ] Run `npm install` in this directory (Wrangler 4.x is a project dev dependency).
- [ ] Copy `.dev.vars.example` to `.dev.vars` and add a non-production OpenAI API key.
- [ ] Confirm `.dev.vars` is not committed.

## B. Run locally with Wrangler

The checked-in D1 ID is a local-only placeholder UUID. It is not a real Cloudflare database ID and must not be used for remote migration or deployment.

```bash
npm run db:local
npm run dev
```

Open the local URL Wrangler prints, then:

- [ ] Register a new test workspace.
- [ ] Create a hotel quote case with two rooms/four guests and explicit dates.
- [ ] Upload a disposable test PDF/XLSX with processing consent and redaction confirmation.
- [ ] Leave original-file retention unchecked for the first run; then separately test the R2 retention option only if needed.
- [ ] Confirm AI-created fields remain pending/unknown.
- [ ] Confirm key fields and each itemized fee against the original document.
- [ ] Generate a comparison and verify stale-result invalidation after changing case requirements.
- [ ] Check that pending/unverified money is not totalled or assigned an assumed currency.
- [ ] Verify unknown mandatory fee blocks a clean approval.
- [ ] Verify rejection can be recorded with a reason even without a comparison.
- [ ] Refresh the browser and confirm the case and review state persisted in local D1.
- [ ] Download JSON and CSV and confirm they reflect the latest case revision.
- [ ] Register a second workspace and verify it cannot read the first workspace's case or source file.

## C. Staging (only after local checks)

1. Run `npx wrangler login`.
2. Create dedicated staging resources:

   ```bash
   npx wrangler d1 create travel-quote-intelligence-staging
   npx wrangler r2 bucket create travel-quote-intelligence-staging-files
   ```

3. Update `wrangler.jsonc` with the actual staging D1 database ID and staging D1/R2 names.
4. Apply the migration to the staging database only after verifying the selected database:

   ```bash
   npx wrangler d1 migrations apply TQI_DB --remote
   ```

5. Set the staging AI secret:

   ```bash
   npx wrangler secret put OPENAI_API_KEY
   ```

6. Deploy only after reviewing the deployment target:

   ```bash
   npm run deploy
   ```

7. Repeat the test checklist against staging with synthetic or explicitly authorized documents.

## D. Do not proceed to real customer documents until

- [ ] Privacy/DPA and AI provider processing terms reviewed.
- [ ] Email verification and password recovery implemented or an access-safe pilot process approved.
- [ ] Login/API rate limits, malware scanning/quarantine and request limits reviewed.
- [ ] Organization role enforcement implemented if more than one staff account is enabled.
- [ ] File retention and deletion schedule implemented and tested.
- [ ] Monitoring, backups/restore, error handling and incident process defined.
- [ ] A real browser end-to-end pass and independent security review completed.

This is an alpha implementation checklist, not a production security certification.
