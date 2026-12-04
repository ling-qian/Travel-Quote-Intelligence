import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

const migration = await readFile(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');

class SqliteD1Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.params = []; }
  bind(...params) { this.params = params; return this; }
  first() { return this.db.prepare(this.sql).get(...this.params) ?? null; }
  all() { return { results: this.db.prepare(this.sql).all(...this.params) }; }
  run() { const result = this.db.prepare(this.sql).run(...this.params); return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } }; }
}
class SqliteD1 {
  constructor() { this.db = new DatabaseSync(':memory:'); this.db.exec(migration); }
  prepare(sql) { return new SqliteD1Statement(this.db, sql); }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const results = statements.map(s => this.db.prepare(s.sql).run(...s.params));
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  close() { this.db.close(); }
}

function extractionFor(supplier, amount) {
  const evidence = (key, value, quote = String(value)) => ({
    key, label: key, value, critical: true, evidence_location: 'Page 1, quote summary', evidence_quote: quote, confidence: 0.97
  });
  return {
    supplier_name: supplier, currency: 'EUR', quoted_amount: amount, amount_type: 'TOTAL',
    check_in: '2027-04-12', check_out: '2027-04-17', rooms: 2, guests: 4, room_type: 'Double room',
    breakfast_status: 'INCLUDED', tax_status: 'EXCLUDED', cancellation_policy: 'Free cancellation until 7 days before arrival',
    deposit_amount: null, other_fees: [{ name: 'City tax', amount: supplier === 'Hotel Alpha' ? 9 : 11, currency: 'EUR', charge_basis: 'PER_PERSON_PER_NIGHT', status: 'EXCLUDED', mandatory: true, evidence_location: 'Page 2, local tax note', evidence_quote: `City tax EUR ${supplier === 'Hotel Alpha' ? 9 : 11} per person per night is not included.` }], extraction_notes: [],
    fields: [
      evidence('supplier_name', supplier), evidence('quoted_amount', amount, `Total price EUR ${amount}`),
      evidence('amount_type', 'TOTAL', 'Total price for the stay'), evidence('currency', 'EUR', 'EUR'),
      evidence('check_in', '2027-04-12', 'Check-in 12 April 2027'), evidence('check_out', '2027-04-17', 'Check-out 17 April 2027'),
      evidence('rooms', 2, '2 rooms'), evidence('guests', 4, '4 guests'), evidence('breakfast_status', 'INCLUDED', 'Breakfast included'),
      evidence('tax_status', 'EXCLUDED', 'City tax is not included'), evidence('cancellation_policy', 'Free cancellation until 7 days before arrival')
    ]
  };
}

function parseCookie(response) {
  const raw = response.headers.get('set-cookie') || '';
  const pair = raw.split(';')[0];
  assert.ok(pair.startsWith('tqi_session='), `Expected session cookie; got: ${raw}`);
  return pair;
}

test('Worker full application flow: register, create case, AI extraction, review, compare, cost, approve, export and tenant isolation', async () => {
  const d1 = new SqliteD1();
  const stored = new Map();
  const env = {
    TQI_DB: d1,
    TQI_FILES: {
      async put(key, value, options) { stored.set(key, { value: new Uint8Array(value), options }); },
      async get(key) { const item = stored.get(key); return item ? { body: item.value } : null; },
      async delete(key) { stored.delete(key); }
    },
    OPENAI_API_KEY: 'test-key-not-real',
    OPENAI_MODEL: 'test-model',
    MAX_UPLOAD_BYTES: '10485760'
  };
  const originalFetch = globalThis.fetch;
  let aiCalls = 0;
  globalThis.fetch = async (input, init = {}) => {
    assert.match(String(input), /\/v1\/responses$/);
    const requestBody = JSON.parse(init.body);
    assert.equal(requestBody.store, false);
    assert.equal(requestBody.text.format.type, 'json_schema');
    const file = requestBody.input[0].content.find(part => part.type === 'input_file');
    const supplier = file.filename.includes('Alpha') ? 'Hotel Alpha' : 'Hotel Beta';
    const amount = supplier === 'Hotel Alpha' ? 840 : 910;
    aiCalls++;
    return new Response(JSON.stringify({
      status: 'completed', output_text: JSON.stringify(extractionFor(supplier, amount)), usage: { input_tokens: 100, output_tokens: 200 }
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const base = 'https://tqi.example.test';
  const call = async (path, { method = 'GET', body, cookie, headers = {} } = {}) => {
    const reqHeaders = new Headers(headers);
    reqHeaders.set('Origin', base);
    if (cookie) reqHeaders.set('Cookie', cookie);
    const request = new Request(`${base}${path}`, { method, headers: reqHeaders, ...(body !== undefined ? { body } : {}) });
    return worker.fetch(request, env);
  };

  try {
    const register = await call('/api/auth/register', {
      method: 'POST', body: JSON.stringify({ email: 'owner@example.test', password: 'a-strong-password-123', organizationName: 'Alpha Travel' }),
      headers: { 'content-type': 'application/json' }
    });
    assert.equal(register.status, 201);
    const ownerCookie = parseCookie(register);

    const createCase = await call('/api/cases', {
      method: 'POST', cookie: ownerCookie,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Rome family hotel review', destination: 'Rome, Italy', check_in: '2027-04-12', check_out: '2027-04-17', rooms: 2, guests: 4, currency: 'EUR', breakfast: 'required', cancellation: 'flexible' })
    });
    assert.equal(createCase.status, 201);
    let bundle = (await createCase.json()).case;
    const caseId = bundle.id;
    assert.equal(bundle.revision, 1);

    async function upload(name, retentionConsent) {
      const form = new FormData();
      form.append('file', new Blob(['%PDF-1.7\nFake but signature-valid fixture for worker integration test'], { type: 'application/pdf' }), name);
      form.set('processConsent', 'true');
      form.set('redactionConfirmed', 'true');
      form.set('retentionConsent', retentionConsent ? 'true' : 'false');
      const response = await call(`/api/cases/${caseId}/sources`, { method: 'POST', cookie: ownerCookie, body: form });
      assert.equal(response.status, 201, await response.clone().text());
      return response.json();
    }

    await upload('Hotel-Alpha-quote.pdf', true);
    await upload('Hotel-Beta-quote.pdf', false);
    assert.equal(aiCalls, 2);
    assert.equal(stored.size, 1, 'Only the explicitly retained source should exist in R2');

    let getCase = await call(`/api/cases/${caseId}`, { cookie: ownerCookie });
    assert.equal(getCase.status, 200);
    bundle = (await getCase.json()).case;
    assert.equal(bundle.offers.length, 2);
    assert.equal(bundle.offers[0].fields.every(f => f.status === 'PENDING'), true);

    // Invalid revisions must be rejected before either the field row or offer value changes.
    const alpha = bundle.offers.find(o => o.supplier === 'Hotel Alpha');
    const alphaAmountField = alpha.fields.find(f => f.key === 'quoted_amount');
    const invalidRevision = await call(`/api/cases/${caseId}/fields/${alphaAmountField.id}`, {
      method: 'PATCH', cookie: ownerCookie, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'REVISED', value: 'not-a-price', reason: 'Correcting the amount', evidence_location: 'Page 1', evidence_quote: 'A clear quoted amount appears on page one.' })
    });
    assert.equal(invalidRevision.status, 400);
    let reread = await call(`/api/cases/${caseId}`, { cookie: ownerCookie });
    let rereadBundle = (await reread.json()).case;
    const unchangedAlpha = rereadBundle.offers.find(o => o.supplier === 'Hotel Alpha');
    assert.equal(unchangedAlpha.quoted_amount, 840);
    assert.equal(unchangedAlpha.fields.find(f => f.key === 'quoted_amount').status, 'PENDING');

    const validRevision = await call(`/api/cases/${caseId}/fields/${alphaAmountField.id}`, {
      method: 'PATCH', cookie: ownerCookie, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'REVISED', value: '845', reason: 'Correcting the amount to match the attached line item', evidence_location: 'Page 1, total section', evidence_quote: 'Grand total EUR 845.00 for the complete stay.' })
    });
    assert.equal(validRevision.status, 200);
    rereadBundle = (await validRevision.json()).case;
    const revisedAlpha = rereadBundle.offers.find(o => o.supplier === 'Hotel Alpha');
    assert.equal(revisedAlpha.quoted_amount, 845);
    assert.equal(revisedAlpha.fields.find(f => f.key === 'quoted_amount').status, 'REVISED');

    const initialCosts = await call(`/api/cases/${caseId}/cost`, { cookie: ownerCookie });
    assert.equal(initialCosts.status, 200);
    const initialCostJson = await initialCosts.json();
    assert.equal(initialCostJson.costs.every(c => c.complete === false), true, 'AI drafts cannot be cost-approved before human review');

    for (const offer of bundle.offers) {
      for (const field of offer.fields) {
        if (field.key === 'quoted_amount' && field.status === 'REVISED') continue;
        const response = await call(`/api/cases/${caseId}/fields/${field.id}`, {
          method: 'PATCH', cookie: ownerCookie, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'CONFIRMED' })
        });
        assert.equal(response.status, 200, `${field.key}: ${await response.clone().text()}`);
      }
    }

    reread = await call(`/api/cases/${caseId}`, { cookie: ownerCookie });
    rereadBundle = (await reread.json()).case;
    for (const offer of rereadBundle.offers) {
      for (const fee of offer.fees) {
        assert.equal(fee.review_status, 'PENDING');
        const feeReview = await call(`/api/cases/${caseId}/fees/${fee.id}`, {
          method: 'PATCH', cookie: ownerCookie, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'CONFIRMED' })
        });
        assert.equal(feeReview.status, 200, await feeReview.clone().text());
      }
    }

    const compare = await call(`/api/cases/${caseId}/compare`, { method: 'POST', cookie: ownerCookie, headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(compare.status, 200);
    const compareJson = await compare.json();
    assert.equal(compareJson.comparison.result, 'SAME_REQUIREMENT');

    const cost = await call(`/api/cases/${caseId}/cost`, { cookie: ownerCookie });
    assert.equal(cost.status, 200);
    const costJson = await cost.json();
    assert.equal(costJson.costs.length, 2);
    assert.equal(costJson.costs.every(c => c.complete === true), true);
    const alphaCost = costJson.costs.find(c => c.supplier === 'Hotel Alpha');
    const betaCost = costJson.costs.find(c => c.supplier === 'Hotel Beta');
    assert.equal(alphaCost.knownMandatoryFees, 180);
    assert.equal(alphaCost.knownSubtotal, 1025);
    assert.equal(betaCost.knownMandatoryFees, 220);
    assert.equal(betaCost.knownSubtotal, 1130);

    const approval = await call(`/api/cases/${caseId}/approval`, {
      method: 'POST', cookie: ownerCookie, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'APPROVED', note: '' })
    });
    assert.equal(approval.status, 201, await approval.clone().text());

    const csv = await call(`/api/cases/${caseId}/export?format=csv`, { cookie: ownerCookie });
    assert.equal(csv.status, 200);
    const csvText = await csv.text();
    assert.match(csvText, /Hotel Alpha|Hotel Beta/);
    const jsonExport = await call(`/api/cases/${caseId}/export?format=json`, { cookie: ownerCookie });
    assert.equal(jsonExport.status, 200);
    assert.equal((await jsonExport.json()).costs.length, 2);

    const retainedSource = bundle.sources.find(s => s.retention_consent);
    assert.ok(retainedSource);
    const download = await call(`/api/sources/${retainedSource.id}/file`, { cookie: ownerCookie });
    assert.equal(download.status, 200);
    assert.match(await download.text(), /Fake but signature-valid/);

    const secondRegister = await call('/api/auth/register', {
      method: 'POST', body: JSON.stringify({ email: 'other@example.test', password: 'another-strong-password-456', organizationName: 'Other Travel' }),
      headers: { 'content-type': 'application/json' }
    });
    assert.equal(secondRegister.status, 201);
    const otherCookie = parseCookie(secondRegister);
    const crossTenant = await call(`/api/cases/${caseId}`, { cookie: otherCookie });
    assert.equal(crossTenant.status, 404, 'A different organization must not be able to read this case');

    // A user must be able to reject an incomplete case even when no comparison exists.
    const rejectedCase = await call('/api/cases', {
      method: 'POST', cookie: otherCookie,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Incomplete quote to reject', destination: 'Milan, Italy', check_in: '2027-05-01', check_out: '2027-05-03', rooms: 1, guests: 2, currency: 'EUR', breakfast: 'none', cancellation: 'none' })
    });
    assert.equal(rejectedCase.status, 201);
    const rejectedCaseId = (await rejectedCase.json()).case.id;
    const rejection = await call(`/api/cases/${rejectedCaseId}/approval`, {
      method: 'POST', cookie: otherCookie, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'REJECTED', note: 'Missing source evidence and comparison.' })
    });
    assert.equal(rejection.status, 201, await rejection.clone().text());

    const badOrigin = await worker.fetch(new Request(`${base}/api/cases`, {
      method: 'POST', headers: { Cookie: ownerCookie, Origin: 'https://attacker.invalid', 'content-type': 'application/json' }, body: '{}'
    }), env);
    assert.equal(badOrigin.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
    d1.close();
  }
});
