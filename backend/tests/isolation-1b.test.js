const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mongoose = require('mongoose');
const { startIsolatedTestServer } = require('./test-harness');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const User = require('../models/User');

let BASE_URL = '';
let srv = null;

test.before(async () => {
  srv = await startIsolatedTestServer(3192);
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

test('1. Two-business data isolation & employee business_id inheritance', async () => {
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
  const bizA = await req('/api/business/register', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `Biz Alpha ${ts}`,
      contact_name: 'Alpha Owner',
      email: `alpha_${ts}@example.com`,
      password: 'AlphaPass@123',
    }),
  });
  const bizB = await req('/api/business/register', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `Biz Beta ${ts}`,
      contact_name: 'Beta Owner',
      email: `beta_${ts}@example.com`,
      password: 'BetaPass@123',
    }),
  });
  assert.equal(bizA.status, 200);
  assert.equal(bizB.status, 200);
  assert.notEqual(bizA.body.account.business_id, bizB.body.account.business_id);

  // Business B creates an employee
  const empB = await req('/api/business/employees', {
    method: 'POST',
    headers: { Authorization: `Bearer ${bizB.body.token}` },
    body: JSON.stringify({
      name: 'Beta Worker',
      email: `betaworker_${ts}@example.com`,
      password: 'TempPass@123',
      must_change_password: true,
    }),
  });
  assert.equal(empB.status, 200);
  assert.equal(empB.body.business_id, bizB.body.account.business_id);
  assert.equal(empB.body.owner_client_id, bizB.body.account.owner_client_id);

  // Business A cannot see Business B's employee in dashboard or employees list
  const dashA = await req('/api/business/dashboard', {
    headers: { Authorization: `Bearer ${bizA.body.token}` },
  });
  assert.equal(dashA.status, 200);
  assert.equal(dashA.body.employees.length, 0);

  const listA = await req('/api/business/employees', {
    headers: { Authorization: `Bearer ${bizA.body.token}` },
  });
  assert.equal(listA.status, 200);
  assert.equal(listA.body.length, 0);

  // Business A cannot modify or delete Business B's employee
  const patchBfromA = await req(`/api/business/employees/${empB.body.employee_id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${bizA.body.token}` },
    body: JSON.stringify({ status: 'Suspended' }),
  });
  assert.equal(patchBfromA.status, 404);

  const delBfromA = await req(`/api/business/employees/${empB.body.employee_id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${bizA.body.token}` },
  });
  assert.equal(delBfromA.status, 404);

  // Verify must_change_password flow for Beta Worker
  const empLogin = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({
      email: `betaworker_${ts}@example.com`,
      password: 'TempPass@123',
    }),
  });
  assert.equal(empLogin.status, 200);
  assert.equal(empLogin.body.account.must_change_password, true);
  assert.equal(empLogin.body.account.business_id, bizB.body.account.business_id);

  // Server must block dashboard access while must_change_password is true (403)
  const blockedDash = await req('/api/business/dashboard', {
    headers: { Authorization: `Bearer ${empLogin.body.token}` },
  });
  assert.equal(blockedDash.status, 403);
  assert.equal(blockedDash.body?.code, 'MUST_CHANGE_PASSWORD');

  const changePw = await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${empLogin.body.token}` },
    body: JSON.stringify({
      current_password: 'TempPass@123',
      new_password: 'NewStrongPass@456',
    }),
  });
  assert.equal(changePw.status, 200);
  assert.equal(changePw.body.account.must_change_password, false);

  // Older token issued before password change must be rejected (401)
  const oldTokenDash = await req('/api/business/dashboard', {
    headers: { Authorization: `Bearer ${empLogin.body.token}` },
  });
  assert.equal(oldTokenDash.status, 401);

  const empRelogin = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({
      email: `betaworker_${ts}@example.com`,
      password: 'NewStrongPass@456',
    }),
  });
  assert.equal(empRelogin.status, 200);
  assert.equal(empRelogin.body.account.must_change_password, false);
});

test('2. Self-signup users stay without a business_id', async () => {
  const ts = Date.now();
  const email = `selfsignup_${ts}@example.com`;
  const reg = await req('/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'SelfPass@123', name: 'Self User' }),
  });
  assert.equal(reg.status, 200);

  await mongoose.connect(srv.testUri);
  const userDoc = await User.findOne({ user_id: reg.body.user_id }).lean();
  await mongoose.disconnect();
  assert.equal(userDoc.business_id, null);
});

test('3. HttpOnly cookie auth + CSRF protection + strict CORS allowlist', async () => {
  const adminLogin = await req('/api/admin/login', {
    method: 'POST',
    headers: { Origin: 'http://localhost:5174' },
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    }),
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.headers.get('access-control-allow-origin'), 'http://localhost:5174');
  assert.equal(adminLogin.headers.get('access-control-allow-credentials'), 'true');

  const setCookies = adminLogin.headers.getSetCookie();
  const sessionCookie = setCookies.find((c) => c.startsWith('mystudio_admin_session='));
  const csrfCookie = setCookies.find((c) => c.startsWith('mystudio_csrf='));
  assert.ok(sessionCookie && sessionCookie.includes('HttpOnly'), 'Session cookie must be HttpOnly');
  assert.ok(csrfCookie, 'CSRF cookie must be set');

  const cookieHeader = [sessionCookie.split(';')[0], csrfCookie.split(';')[0]].join('; ');
  const csrfValue = csrfCookie.split(';')[0].split('=')[1];

  // Cookie-authenticated GET works without CSRF header
  const meOk = await req('/api/admin/me', {
    headers: { Cookie: cookieHeader },
  });
  assert.equal(meOk.status, 200);

  // Cookie-authenticated POST without x-csrf-token is refused (403)
  const postNoCsrf = await req('/api/plans', {
    method: 'POST',
    headers: { Cookie: cookieHeader },
    body: JSON.stringify({ name: 'ShouldFail', price: 10 }),
  });
  assert.equal(postNoCsrf.status, 403);

  // Cookie-authenticated POST with valid x-csrf-token passes CSRF check (hits validation/logic)
  const postWithCsrf = await req('/api/admin/logout', {
    method: 'POST',
    headers: { Cookie: cookieHeader, 'x-csrf-token': csrfValue },
  });
  assert.equal(postWithCsrf.status, 200);

  // Disallowed browser Origin is rejected by CORS
  const badCors = await req('/health', {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(badCors.headers.get('access-control-allow-origin'), null);
});
