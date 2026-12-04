import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

test('Worker health endpoint reports configured bindings without requiring a session', async () => {
  const response = await worker.fetch(new Request('https://example.test/api/health'), {
    TQI_DB: {}, TQI_FILES: {}, OPENAI_API_KEY: 'test-secret'
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.d1Configured, true);
  assert.equal(payload.r2Configured, true);
  assert.equal(payload.aiConfigured, true);
});

test('Worker serves static assets through the ASSETS binding', async () => {
  const response = await worker.fetch(new Request('https://example.test/'), {
    ASSETS: { fetch: async () => new Response('static-ok', { status: 200 }) }
  });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'static-ok');
});
