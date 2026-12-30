const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { startIsolatedTestServer } = require('./test-harness');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

let BASE_URL = '';
let srv = null;

test.before(async () => {
  srv = await startIsolatedTestServer(3191);
  BASE_URL = srv.baseUrl;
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
  return { status: res.status, body, headers: res.headers };
}

function makeTestToken(payload, secret = process.env.SESSION_SECRET) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

test('1. Public health, plans, and contact-settings routes respond 200', async () => {
  assert.equal((await req('/health')).status, 200);
  assert.equal((await req('/api/plans')).status, 200);
  assert.equal((await req('/api/contact-settings')).status, 200);
});

test('2. Unauthenticated requests to all admin, business, and protected user routes are refused (401)', async () => {
  const endpoints = [
    ['GET', '/api/admin/me'],
    ['GET', '/api/users'],
    ['POST', '/api/users/fakeid/status'],
    ['DELETE', '/api/users/fakeid'],
    ['GET', '/api/business-clients'],
    ['POST', '/api/business-clients'],
    ['POST', '/api/business-clients/fakeid/status'],
    ['POST', '/api/business-clients/fakeid/reset-password'],
    ['DELETE', '/api/business-clients/fakeid'],
    ['GET', '/api/licenses'],
    ['POST', '/api/licenses'],
    ['POST', '/api/licenses/fakeid/status'],
    ['DELETE', '/api/licenses/fakeid'],
    ['GET', '/api/devices'],
    ['GET', '/api/transactions'],
    ['POST', '/api/plans'],
    ['PUT', '/api/plans/fakeid'],
    ['DELETE', '/api/plans/fakeid'],
    ['POST', '/api/purchase'],
    ['GET', '/api/activities'],
    ['PUT', '/api/contact-settings'],
    ['GET', '/api/messages'],
    ['PUT', '/api/messages/fakeid/status'],
    ['GET', '/api/messages/pending/count'],
    ['GET', '/api/analytics/summary'],
    ['POST', '/v1/licenses/buy'],
    ['POST', '/api/business/register'],
    ['GET', '/api/business/me'],
    ['GET', '/api/business/dashboard'],
    ['GET', '/api/business/employees'],
    ['POST', '/api/business/employees'],
    ['PATCH', '/api/business/employees/fakeid'],
    ['DELETE', '/api/business/employees/fakeid'],
  ];

  for (const [method, urlPath] of endpoints) {
    const r = await req(urlPath, { method });
    assert.equal(r.status, 401, `Expected 401 for ${method} ${urlPath}, got ${r.status}`);
  }
});

test('3. Expired and forged tokens are refused (401)', async () => {
  const expiredAdmin = makeTestToken({
    scope: 'admin',
    email: process.env.ADMIN_EMAIL,
    name: 'Super Admin',
    exp: Date.now() - 60_000,
  });
  const expiredUser = makeTestToken({
    scope: 'user',
    user_id: 'TR-UFAKE',
    exp: Date.now() - 60_000,
  });
  const forgedWrongSecret = makeTestToken(
    { scope: 'admin', email: process.env.ADMIN_EMAIL, exp: Date.now() + 60_000 },
    'wrong_secret_value'
  );
  const forgedMalformed = 'notavalid.token.atall';

  assert.equal((await req('/api/admin/me', { headers: { 'x-admin-token': expiredAdmin } })).status, 401);
  assert.equal((await req('/api/users', { headers: { 'x-admin-token': forgedWrongSecret } })).status, 401);
  assert.equal((await req('/api/users', { headers: { 'x-admin-token': forgedMalformed } })).status, 401);
  assert.equal((await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${expiredUser}` },
    body: JSON.stringify({ device_id: 'DEV-EXP' }),
  })).status, 401);
  assert.equal((await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${forgedWrongSecret}` },
    body: JSON.stringify({ device_id: 'DEV-FORGED' }),
  })).status, 401);
});

test('4. Admin sign-in works and grants access to admin routes, but refuses business routes', async () => {
  assert.ok(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD, 'ADMIN_EMAIL and ADMIN_PASSWORD must be set in env');
  const login = await req('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    }),
  });
  assert.equal(login.status, 200);
  assert.ok(login.body?.token, 'Admin login must return a token');

  const me = await req('/api/admin/me', { headers: { 'x-admin-token': login.body.token } });
  assert.equal(me.status, 200);

  for (const adminGet of ['/api/users', '/api/business-clients', '/api/licenses', '/api/devices', '/api/transactions', '/api/activities', '/api/messages', '/api/messages/pending/count', '/api/analytics/summary']) {
    const r = await req(adminGet, { headers: { 'x-admin-token': login.body.token } });
    assert.equal(r.status, 200, `Expected 200 for ${adminGet}, got ${r.status}`);
  }

  // Admin token cannot call business-scoped endpoints
  assert.equal((await req('/api/business/me', { headers: { Authorization: `Bearer ${login.body.token}` } })).status, 401);
});

test('6. Business registration is admin-only and employee token cannot use owner-only routes', async () => {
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
  const ownerEmail = `owner_rbac_${ts}@example.com`;
  const empEmail = `emp_rbac_${ts}@example.com`;
  const pass = 'RbacTest@123';

  // Admin registers a business
  const regBiz = await req('/api/business/register', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `RBAC Co ${ts}`,
      contact_name: 'Owner One',
      email: ownerEmail,
      password: pass,
    }),
  });
  assert.equal(regBiz.status, 200);
  assert.ok(regBiz.body?.token);
  const ownerToken = regBiz.body.token;

  // Owner creates an employee
  const createEmp = await req('/api/business/employees', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({
      name: 'Employee One',
      email: empEmail,
      password: pass,
      department: 'Studio',
    }),
  });
  assert.equal(createEmp.status, 200);
  const empId = createEmp.body?._id;
  assert.ok(empId);

  // Employee signs in
  const empLogin = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: empEmail, password: pass }),
  });
  assert.equal(empLogin.status, 200);
  const empToken = empLogin.body.token;
  assert.equal(empLogin.body?.account?.role, 'employee');

  // Employee can access /me and /dashboard
  assert.equal((await req('/api/business/me', { headers: { Authorization: `Bearer ${empToken}` } })).status, 200);
  assert.equal((await req('/api/business/dashboard', { headers: { Authorization: `Bearer ${empToken}` } })).status, 200);

  // Employee CANNOT use owner-only routes (403) or admin routes (401)
  assert.equal((await req('/api/business/employees', { headers: { Authorization: `Bearer ${empToken}` } })).status, 403);
  assert.equal((await req('/api/business/employees', {
    method: 'POST',
    headers: { Authorization: `Bearer ${empToken}` },
    body: JSON.stringify({ name: 'X', email: `x_${ts}@example.com`, password: pass }),
  })).status, 403);
  assert.equal((await req(`/api/business/employees/${empId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${empToken}` },
    body: JSON.stringify({ status: 'Suspended' }),
  })).status, 403);
  assert.equal((await req(`/api/business/employees/${empId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${empToken}` },
  })).status, 403);
  assert.equal((await req('/api/business/register', {
    method: 'POST',
    headers: { Authorization: `Bearer ${empToken}` },
    body: JSON.stringify({ company_name: 'X', email: `y_${ts}@example.com`, password: pass }),
  })).status, 401);
});

test('5. Desktop sign-up/sign-in works and /v1/* rejects unauthenticated & cross-user attacks', async () => {
  const ts = Date.now();
  const emailA = `sec_test_a_${ts}@example.com`;
  const emailB = `sec_test_b_${ts}@example.com`;
  const pass = 'TestPass@123';

  const regA = await req('/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: emailA, password: pass, name: 'Test User A' }),
  });
  assert.equal(regA.status, 200);
  assert.ok(regA.body?.token);
  assert.ok(regA.body?.user_id);

  const regB = await req('/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: emailB, password: pass, name: 'Test User B' }),
  });
  assert.equal(regB.status, 200);
  assert.ok(regB.body?.token);

  const loginA = await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: emailA, password: pass }),
  });
  assert.equal(loginA.status, 200);
  assert.ok(loginA.body?.token);
  assert.equal(loginA.body?.user_id, regA.body.user_id);

  // Unauthenticated /v1/* attempts knowing only user_id or email MUST fail (401)
  assert.equal((await req('/v1/verify-license', {
    method: 'POST',
    body: JSON.stringify({ user_id: regA.body.user_id, device_id: 'DEV-ATTACK', software_version: '1.0.0' }),
  })).status, 401);
  assert.equal((await req(`/v1/licenses/status/${regA.body.user_id}`)).status, 401);
  assert.equal((await req('/v1/auth/phone', {
    method: 'POST',
    body: JSON.stringify({ user_id: regA.body.user_id, email: emailA, phone: '9999999999' }),
  })).status, 401);
  assert.equal((await req('/v1/auth/email', {
    method: 'POST',
    body: JSON.stringify({ user_id: regA.body.user_id, email: emailA, new_email: 'hacked@example.com' }),
  })).status, 401);
  assert.equal((await req('/v1/auth/password', {
    method: 'POST',
    body: JSON.stringify({ email: emailA, current_password: pass, new_password: 'NewPassword@123' }),
  })).status, 401);

  // Cross-user attempts with User B's token targeting User A MUST fail (403)
  assert.equal((await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regB.body.token}` },
    body: JSON.stringify({ user_id: regA.body.user_id, device_id: 'DEV-CROSS', software_version: '1.0.0' }),
  })).status, 403);
  assert.equal((await req(`/v1/licenses/status/${regA.body.user_id}`, {
    headers: { Authorization: `Bearer ${regB.body.token}` },
  })).status, 403);

  // Wrong role: User A's token calling admin or business routes MUST fail (401)
  assert.equal((await req('/api/users', { headers: { Authorization: `Bearer ${loginA.body.token}` } })).status, 401);
  assert.equal((await req('/v1/licenses/buy', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginA.body.token}` },
    body: JSON.stringify({ user_id: regA.body.user_id, plan: 'Pro' }),
  })).status, 401);
  assert.equal((await req('/api/business/me', { headers: { Authorization: `Bearer ${loginA.body.token}` } })).status, 401);

  // Legitimate desktop license verification & status with User A's own token MUST succeed
  const okVerify = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginA.body.token}` },
    body: JSON.stringify({ user_id: regA.body.user_id, device_id: `DEV-OK-${ts}`, software_version: '1.0.0' }),
  });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.body?.account_status, 'Active');

  const okStatus = await req(`/v1/licenses/status/${regA.body.user_id}`, {
    headers: { Authorization: `Bearer ${loginA.body.token}` },
  });
  assert.equal(okStatus.status, 200);
});
