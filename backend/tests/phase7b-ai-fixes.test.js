const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
process.env.AI_PROVIDER_MODE = 'fake';
const { startIsolatedTestServer } = require('./test-harness');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

let BASE_URL = '';
let WS_BASE = '';
let srv = null;

test.before(async () => {
  srv = await startIsolatedTestServer(3199);
  BASE_URL = srv.baseUrl;
  WS_BASE = BASE_URL.replace(/^http/, 'ws');
});

test.after(async () => {
  if (srv) await srv.stop();
});

async function req(urlPath, options = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body };
}

function connectWs(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws/ai-help?token=${encodeURIComponent(token)}`);
    const queue = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (waiters.length > 0) waiters.shift()(msg);
      else queue.push(msg);
    });
    ws.addEventListener('open', () => {
      resolve({
        ws,
        nextMessage(timeoutMs = 5000) {
          if (queue.length > 0) return Promise.resolve(queue.shift());
          return new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error('WS timeout')), timeoutMs);
            waiters.push((m) => { clearTimeout(t); res(m); });
          });
        },
        sendJson(obj) { ws.send(JSON.stringify(obj)); },
        close() { ws.close(); },
      });
    });
    ws.addEventListener('error', reject);
  });
}

test('Phase 7B: Safe vs Ask fix policy per plan, unknown action refusal, fix audit trail & untrusted logs', async () => {
  const adminLogin = await req('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.token;
  const ts = Date.now();

  await req('/api/plans', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ name: `Low7B_${ts}`, plan_type: 'Business Plan', price: 499, duration_days: 30, ai_tier: 'low', allow_own_ai_key: true }),
  });
  await req('/api/plans', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ name: `High7B_${ts}`, plan_type: 'Business Plan', price: 1999, duration_days: 30, ai_tier: 'high', allow_own_ai_key: false }),
  });

  await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ company_name: `LowCo7B ${ts}`, contact_name: 'OL', email: `p7b_low_${ts}@example.com`, password: 'OwnerPass@123', plan: `Low7B_${ts}`, seats: 5 }),
  });
  await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ company_name: `HighCo7B ${ts}`, contact_name: 'OH', email: `p7b_high_${ts}@example.com`, password: 'OwnerPass@123', plan: `High7B_${ts}`, seats: 5 }),
  });

  const lBiz = await req('/api/business/login', { method: 'POST', body: JSON.stringify({ email: `p7b_low_${ts}@example.com`, password: 'OwnerPass@123' }) });
  const lowOwnerTok = (await req('/api/business/change-password', { method: 'POST', headers: { Authorization: `Bearer ${lBiz.body.token}` }, body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }) })).body.token;
  const hBiz = await req('/api/business/login', { method: 'POST', body: JSON.stringify({ email: `p7b_high_${ts}@example.com`, password: 'OwnerPass@123' }) });
  const highOwnerTok = (await req('/api/business/change-password', { method: 'POST', headers: { Authorization: `Bearer ${hBiz.body.token}` }, body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }) })).body.token;

  const cLow = await req('/api/business/customers', { method: 'POST', headers: { Authorization: `Bearer ${lowOwnerTok}` }, body: JSON.stringify({ name: 'CL', email: `cl7b_${ts}@example.com` }) });
  const cHigh = await req('/api/business/customers', { method: 'POST', headers: { Authorization: `Bearer ${highOwnerTok}` }, body: JSON.stringify({ name: 'CH', email: `ch7b_${ts}@example.com` }) });

  const dLow = await req('/v1/auth/login', { method: 'POST', body: JSON.stringify({ email_or_phone: cLow.body.customer.user_id, password: cLow.body.temp_password }) });
  const lowUserTok = (await req('/v1/auth/password', { method: 'POST', headers: { Authorization: `Bearer ${dLow.body.token}` }, body: JSON.stringify({ current_password: cLow.body.temp_password, new_password: 'CustNew@123' }) })).body.token;
  const dHigh = await req('/v1/auth/login', { method: 'POST', body: JSON.stringify({ email_or_phone: cHigh.body.customer.user_id, password: cHigh.body.temp_password }) });
  const highUserTok = (await req('/v1/auth/password', { method: 'POST', headers: { Authorization: `Bearer ${dHigh.body.token}` }, body: JSON.stringify({ current_password: cHigh.body.temp_password, new_password: 'CustNew@123' }) })).body.token;

  // Low plan: safe fix allowed, ask fix refused, unknown fix refused
  const wsLow = await connectWs(lowUserTok);
  await wsLow.nextMessage();
  wsLow.sendJson({ type: 'consent', accepted: true });
  await wsLow.nextMessage();

  wsLow.sendJson({ type: 'chat', message: 'Fix VBG __PROPOSE_SAFE_FIX__' });
  const safeReply = await wsLow.nextMessage();
  assert.equal(safeReply.proposed_fix.type, 'reload_vbg_model');
  assert.equal(safeReply.proposed_fix.risk, 'safe');
  assert.equal(safeReply.proposed_fix.undoable, false);

  wsLow.sendJson({ type: 'chat', message: 'Change fps __PROPOSE_ASK_FIX__' });
  const askBlockedOnLow = await wsLow.nextMessage();
  assert.equal(askBlockedOnLow.proposed_fix, null);
  assert.match(askBlockedOnLow.fix_policy_error, /High AI plan/i);

  wsLow.sendJson({ type: 'chat', message: 'Run shell __PROPOSE_UNKNOWN_FIX__' });
  const unknownBlocked = await wsLow.nextMessage();
  assert.equal(unknownBlocked.proposed_fix, null);
  assert.match(unknownBlocked.fix_policy_error, /not in the allowed fix list/i);
  wsLow.close();

  // High plan: ask fix allowed + fix_audit trail (confirmed, applied, undone)
  const wsHigh = await connectWs(highUserTok);
  await wsHigh.nextMessage();
  wsHigh.sendJson({ type: 'consent', accepted: true });
  await wsHigh.nextMessage();

  wsHigh.sendJson({ type: 'chat', message: 'Change fps __PROPOSE_ASK_FIX__' });
  const askOnHigh = await wsHigh.nextMessage();
  assert.equal(askOnHigh.proposed_fix.type, 'change_video_settings');
  assert.equal(askOnHigh.proposed_fix.risk, 'ask');
  assert.equal(askOnHigh.proposed_fix.undoable, true);

  wsHigh.sendJson({ type: 'fix_audit', event: 'fix_confirmed', action_id: askOnHigh.proposed_fix.action_id, action_type: 'change_video_settings', params: { fps: 30 }, summary: 'Confirmed fps=30' });
  const ack1 = await wsHigh.nextMessage();
  assert.equal(ack1.type, 'fix_audit_ack');
  assert.equal(ack1.event, 'fix_confirmed');

  wsHigh.sendJson({ type: 'fix_audit', event: 'fix_applied', action_id: askOnHigh.proposed_fix.action_id, action_type: 'change_video_settings', params: { fps: 30 }, summary: 'Applied fps=30' });
  assert.equal((await wsHigh.nextMessage()).event, 'fix_applied');

  wsHigh.sendJson({ type: 'fix_audit', event: 'fix_undone', action_id: askOnHigh.proposed_fix.action_id, action_type: 'change_video_settings', params: { fps: 30 }, summary: 'Undid fps=30' });
  assert.equal((await wsHigh.nextMessage()).event, 'fix_undone');
  wsHigh.close();

  const auditRes = await req('/api/admin/ai-audit-logs?limit=25', { headers: { 'x-admin-token': adminToken } });
  assert.equal(auditRes.status, 200);
  const events = auditRes.body.map((l) => l.event_type);
  assert.ok(events.includes('fix_proposed'));
  assert.ok(events.includes('fix_rejected'));
  assert.ok(events.includes('fix_confirmed'));
  assert.ok(events.includes('fix_applied'));
  assert.ok(events.includes('fix_undone'));
});
