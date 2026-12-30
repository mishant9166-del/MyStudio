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
  srv = await startIsolatedTestServer(3198);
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
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

function connectWs(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws/ai-help?token=${encodeURIComponent(token)}`);
    const queue = [];
    const waiters = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (waiters.length > 0) {
        waiters.shift()(msg);
      } else {
        queue.push(msg);
      }
    });
    ws.addEventListener('open', () => {
      resolve({
        ws,
        nextMessage(timeoutMs = 5000) {
          if (queue.length > 0) return Promise.resolve(queue.shift());
          return new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error('WS message timeout')), timeoutMs);
            waiters.push((m) => {
              clearTimeout(t);
              res(m);
            });
          });
        },
        sendJson(obj) {
          ws.send(JSON.stringify(obj));
        },
        close() {
          ws.close();
        },
      });
    });
    ws.addEventListener('error', (err) => reject(err));
  });
}

test('Phase 7A: Server-side AI WebSocket, consent, secret redaction, token+request quotas, kill switch & budget', async () => {
  const adminLogin = await req('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.token;

  const ts = Date.now();

  // 1. Create Low and High plans with AI tiers & limits
  const lowPlan = await req('/api/plans', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      name: `LowAI_${ts}`,
      plan_type: 'Business Plan',
      price: 499,
      duration_days: 30,
      seats: 5,
      devices_per_seat: 2,
      ai_tier: 'low',
      allow_own_ai_key: true,
      ai_limits: {
        daily_requests: 2,
        weekly_requests: 5,
        monthly_requests: 10,
        daily_tokens: 500,
        weekly_tokens: 2000,
        monthly_tokens: 5000,
        business_monthly_requests: 3,
        business_monthly_tokens: 5000,
      },
    }),
  });
  assert.equal(lowPlan.status, 200);

  const highPlan = await req('/api/plans', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      name: `HighAI_${ts}`,
      plan_type: 'Business Plan',
      price: 1999,
      duration_days: 30,
      seats: 5,
      devices_per_seat: 2,
      ai_tier: 'high',
      allow_own_ai_key: false,
      ai_limits: {
        daily_requests: 50,
        weekly_requests: 200,
        monthly_requests: 500,
        daily_tokens: 50000,
        weekly_tokens: 200000,
        monthly_tokens: 500000,
        business_monthly_requests: 1000,
        business_monthly_tokens: 1000000,
      },
    }),
  });
  assert.equal(highPlan.status, 200);

  // 2. Create Business A (Low) & Business B (High) and one desktop customer each
  const bizA = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `LowAI Co ${ts}`,
      contact_name: 'Owner Low',
      email: `p7_low_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: `LowAI_${ts}`,
      seats: 5,
      devices_per_seat: 2,
    }),
  });
  assert.equal(bizA.status, 200);

  const bizB = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `HighAI Co ${ts}`,
      contact_name: 'Owner High',
      email: `p7_high_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: `HighAI_${ts}`,
      seats: 5,
      devices_per_seat: 2,
    }),
  });
  assert.equal(bizB.status, 200);

  const loginBizA = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `p7_low_${ts}@example.com`, password: 'OwnerPass@123' }),
  });
  const ownerAToken = (await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginBizA.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  })).body.token;

  const loginBizB = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `p7_high_${ts}@example.com`, password: 'OwnerPass@123' }),
  });
  const ownerBToken = (await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginBizB.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  })).body.token;

  const custA = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Cust Low', email: `c_low_${ts}@example.com` }),
  });
  assert.equal(custA.status, 200);

  const custB = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerBToken}` },
    body: JSON.stringify({ name: 'Cust High', email: `c_high_${ts}@example.com` }),
  });
  assert.equal(custB.status, 200);

  // Desktop login + password change for Cust A & Cust B
  const dLoginA = await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: custA.body.customer.user_id, password: custA.body.temp_password }),
  });
  assert.equal(dLoginA.status, 200);
  const userAToken = (await req('/v1/auth/password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${dLoginA.body.token}` },
    body: JSON.stringify({ current_password: custA.body.temp_password, new_password: 'CustNew@123' }),
  })).body.token;

  const dLoginB = await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: custB.body.customer.user_id, password: custB.body.temp_password }),
  });
  assert.equal(dLoginB.status, 200);
  const userBToken = (await req('/v1/auth/password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${dLoginB.body.token}` },
    body: JSON.stringify({ current_password: custB.body.temp_password, new_password: 'CustNew@123' }),
  })).body.token;

  // 3. Unauthorized WS must fail
  const badWs = await connectWs('invalid_token');
  const badMsg = await badWs.nextMessage();
  assert.equal(badMsg.type, 'error');
  assert.equal(badMsg.code, 'UNAUTHORIZED');
  badWs.close();

  // 4. Connect Cust A (Low plan) over WS
  const wsA = await connectWs(userAToken);
  const welcomeA = await wsA.nextMessage();
  assert.equal(welcomeA.type, 'welcome');
  assert.equal(welcomeA.quota.ai_tier, 'low');
  assert.equal(welcomeA.quota.allow_own_key, true);

  // Sending before consent -> CONSENT_REQUIRED
  wsA.sendJson({ type: 'chat', message: 'Hello before consent' });
  const noConsent = await wsA.nextMessage();
  assert.equal(noConsent.type, 'error');
  assert.equal(noConsent.code, 'CONSENT_REQUIRED');

  // Accept consent
  wsA.sendJson({ type: 'consent', accepted: true });
  const consentAck = await wsA.nextMessage();
  assert.equal(consentAck.type, 'consent_ack');
  assert.equal(consentAck.accepted, true);

  // Send diagnostics containing secrets -> must be redacted before AI provider and audit logs
  wsA.sendJson({
    type: 'diagnostics',
    message: 'My camera stutters AIzaSyFakeSecretKey123456789012345',
    diagnostics: {
      os: 'Windows 11',
      streamKey: 'live_super_secret_999',
      rtmpUrl: 'rtmp://ingest.example.com/live/mysecretstreamkey',
    },
  });
  const diagReply = await wsA.nextMessage();
  assert.equal(diagReply.type, 'reply');
  assert.ok(!diagReply.reply.includes('live_super_secret_999'));
  assert.ok(!diagReply.reply.includes('mysecretstreamkey'));
  assert.ok(diagReply.usage.total_tokens > 0);
  assert.equal(diagReply.quota.remaining.daily_requests, 1);

  // Check /api/v1/ai/usage
  const usageRes = await req('/api/v1/ai/usage', {
    headers: { Authorization: `Bearer ${userAToken}` },
  });
  assert.equal(usageRes.status, 200);
  assert.equal(usageRes.body.remaining.daily_requests, 1);
  assert.ok(usageRes.body.reset_times.daily);
  assert.ok(usageRes.body.reset_times.weekly);
  assert.ok(usageRes.body.reset_times.monthly);

  // Second request succeeds, third hits daily_requests=2 limit
  wsA.sendJson({ type: 'chat', message: 'Second help question' });
  const reply2 = await wsA.nextMessage();
  assert.equal(reply2.type, 'reply');
  assert.equal(reply2.quota.remaining.daily_requests, 0);

  wsA.sendJson({ type: 'chat', message: 'Third help question' });
  const quotaErr = await wsA.nextMessage();
  assert.equal(quotaErr.type, 'error');
  assert.equal(quotaErr.code, 'QUOTA_EXCEEDED');
  assert.equal(quotaErr.quota.allow_own_key, true);
  wsA.close();

  // 5. Admin kill switch & monthly budget enforcement on High-plan User B
  const killRes = await req('/api/admin/ai-settings', {
    method: 'PUT',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ kill_switch: true, monthly_budget_usd: 50 }),
  });
  assert.equal(killRes.status, 200);

  const wsB = await connectWs(userBToken);
  const welcomeB = await wsB.nextMessage();
  assert.equal(welcomeB.quota.ai_tier, 'high');
  assert.ok(welcomeB.quota.approved_fix_types.includes('reload_vbg_model'));

  wsB.sendJson({ type: 'consent', accepted: true });
  await wsB.nextMessage();

  wsB.sendJson({ type: 'chat', message: 'Help while kill switch active' });
  const killBlocked = await wsB.nextMessage();
  assert.equal(killBlocked.type, 'error');
  assert.equal(killBlocked.code, 'AI_KILL_SWITCH_ACTIVE');

  // Disable kill switch, set budget to 0 -> blocked by budget
  await req('/api/admin/ai-settings', {
    method: 'PUT',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ kill_switch: false, monthly_budget_usd: 0 }),
  });
  wsB.sendJson({ type: 'chat', message: 'Help while budget 0' });
  const budgetBlocked = await wsB.nextMessage();
  assert.equal(budgetBlocked.type, 'error');
  assert.equal(budgetBlocked.code, 'AI_MONTHLY_BUDGET_EXCEEDED');

  // Restore budget -> succeeds
  await req('/api/admin/ai-settings', {
    method: 'PUT',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ kill_switch: false, monthly_budget_usd: 100 }),
  });
  wsB.sendJson({ type: 'chat', message: 'Help after budget restored' });
  const replyB = await wsB.nextMessage();
  assert.equal(replyB.type, 'reply');
  wsB.close();

  // 6. Verify audit logs contain no raw secrets
  const auditRes = await req('/api/admin/ai-audit-logs?limit=20', {
    headers: { 'x-admin-token': adminToken },
  });
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.body.length >= 5);
  const rawAudit = JSON.stringify(auditRes.body);
  assert.ok(!rawAudit.includes('AIzaSyFakeSecretKey123456789012345'));
  assert.ok(!rawAudit.includes('live_super_secret_999'));
  assert.ok(!rawAudit.includes('mysecretstreamkey'));

  // 7. Server-side /api/v1/ai/assist returns functionCalls for local execution
  const assistRes = await req('/api/v1/ai/assist', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userBToken}` },
    body: JSON.stringify({ text: 'Please __TOOL_SET_SCENE__ to Main' }),
  });
  assert.equal(assistRes.status, 200);
  assert.equal(assistRes.body.success, true);
  assert.equal(assistRes.body.functionCalls[0].name, 'switch_scene');

  // 8. Self-signup user without a business: off by default, then limited when Admin turns on
  const ssEmail = `selfsignup_${ts}@example.com`;
  const ssReg = await req('/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Self Signup', email: ssEmail, password: 'SelfPass@123' }),
  });
  assert.equal(ssReg.status, 200);
  const ssToken = ssReg.body.token;

  const ssBlocked = await req('/api/v1/ai/assist', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ssToken}` },
    body: JSON.stringify({ text: 'Hello from self-signup' }),
  });
  assert.equal(ssBlocked.status, 429);
  assert.equal(ssBlocked.body.errorCode, 'SELF_SIGNUP_AI_DISABLED');
  assert.equal(ssBlocked.body.quota.allow_own_key, true);

  await req('/api/admin/ai-settings', {
    method: 'PUT',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      self_signup_ai_enabled: true,
      self_signup_ai_limits: { daily_requests: 1, weekly_requests: 5, monthly_requests: 10, daily_tokens: 5000, weekly_tokens: 15000, monthly_tokens: 30000 },
    }),
  });

  const ssAllowed = await req('/api/v1/ai/assist', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ssToken}` },
    body: JSON.stringify({ text: 'Hello after admin enabled' }),
  });
  assert.equal(ssAllowed.status, 200);

  const ssLimit = await req('/api/v1/ai/assist', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ssToken}` },
    body: JSON.stringify({ text: 'Second self-signup request' }),
  });
  assert.equal(ssLimit.status, 429);
  assert.equal(ssLimit.body.errorCode, 'QUOTA_EXCEEDED');
});
