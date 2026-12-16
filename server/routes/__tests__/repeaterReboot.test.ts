import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import lan from '../lan.js';
import { errorHandler } from '../../middleware/errorHandler.js';

test('reboot addresses only the requested repeater and forwards Freebox failures', async t => {
  const app = express();
  app.use('/api/lan', lan);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const localFetch = globalThis.fetch;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(`${options.method} ${new URL(url).pathname}`);
    assert.equal(options.body, '{}');
    return Response.json(calls.length === 1 ? { success: true } :
      { success: false, error_code: 'insufficient_rights' });
  });
  const post = (id: string) => localFetch(
    `http://127.0.0.1:${address.port}/api/lan/repeaters/${id}/reboot`, { method: 'POST' }
  );
  assert.equal((await post('invalid')).status, 400);
  assert.equal((await post('0')).status, 200);
  const denied = await post('23');
  assert.equal(denied.status, 502);
  assert.equal((await denied.json()).error_code, 'insufficient_rights');
  assert.equal(calls.length, 2);
  assert.match(calls[0], /^POST \/api\/v[0-9]+\/repeater\/0\/reboot$/);
  assert.match(calls[1], /^POST \/api\/v[0-9]+\/repeater\/23\/reboot$/);
});
