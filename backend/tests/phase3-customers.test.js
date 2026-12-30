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
  srv = await startIsolatedTestServer(3194);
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
  return { status: res.status, body };
}

test('Phase 3: Business customers CRUD, seats, blocking, reset, permissions, isolation & self-signup safety', async () => {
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
  // Create Business A (seats=2) and Business B (seats=5)
  const bizA = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `CustCo A ${ts}`,
      contact_name: 'Owner A',
      email: `p3_a_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: 'Starter',
      seats: 2,
      employee_limit: 5,
    }),
  });
  const bizB = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `CustCo B ${ts}`,
      contact_name: 'Owner B',
      email: `p3_b_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: 'Starter',
      seats: 5,
      employee_limit: 5,
    }),
  });
  assert.equal(bizA.status, 200);
  assert.equal(bizB.status, 200);

  // Owners change temp password
  const loginA = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `p3_a_${ts}@example.com`, password: 'OwnerPass@123' }),
  });
  const chA = await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginA.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  });
  const ownerAToken = chA.body.token;

  const loginB = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `p3_b_${ts}@example.com`, password: 'OwnerPass@123' }),
  });
  const chB = await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginB.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  });
  const ownerBToken = chB.body.token;

  // Existing self-signup user MUST NOT be linked or changed
  const selfEmail = `self_p3_${ts}@example.com`;
  const selfReg = await req('/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: selfEmail, password: 'SelfPass@123', name: 'Self Signup' }),
  });
  assert.equal(selfReg.status, 200);

  const dupSelf = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Hijack', email: selfEmail, phone: '9876543210' }),
  });
  assert.equal(dupSelf.status, 400);

  await mongoose.connect(srv.testUri);
  const selfAfter = await User.findOne({ user_id: selfReg.body.user_id }).lean();
  await mongoose.disconnect();
  assert.equal(selfAfter.business_id, null);

  // 1. Owner A adds Customer 1 & Customer 2 (seats = 2)
  const c1 = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Alice', email: `alice_${ts}@example.com`, phone: '9111111111' }),
  });
  assert.equal(c1.status, 200);
  assert.ok(c1.body.customer.user_id.startsWith('CUST-'));
  assert.ok(c1.body.temp_password);
  assert.equal(c1.body.seatsUsed, 1);

  const c2 = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Bob', email: `bob_${ts}@example.com`, phone: '9222222222' }),
  });
  assert.equal(c2.status, 200);
  assert.equal(c2.body.seatsUsed, 2);

  // 3rd customer refused due to seat limit
  const c3Fail = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Charlie', email: `charlie_${ts}@example.com` }),
  });
  assert.equal(c3Fail.status, 403);
  assert.equal(c3Fail.body.code, 'SEAT_LIMIT_REACHED');

  // 2. Customer 1 signs in with User ID + temp_password -> must_change_password enforced on server
  const custLogin = await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: c1.body.customer.user_id, password: c1.body.temp_password }),
  });
  assert.equal(custLogin.status, 200);
  assert.equal(custLogin.body.must_change_password, true);

  const blockedVerify = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custLogin.body.token}` },
    body: JSON.stringify({ user_id: c1.body.customer.user_id, device_id: 'DEV-C1' }),
  });
  assert.equal(blockedVerify.status, 403);
  assert.equal(blockedVerify.body.code, 'MUST_CHANGE_PASSWORD');

  const custPwChange = await req('/v1/auth/password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custLogin.body.token}` },
    body: JSON.stringify({ current_password: c1.body.temp_password, new_password: 'AliceNew@123' }),
  });
  assert.equal(custPwChange.status, 200);
  const custToken = custPwChange.body.token;

  // Now verify-license succeeds
  const okVerify = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: c1.body.customer.user_id, device_id: 'DEV-C1' }),
  });
  assert.equal(okVerify.status, 200);

  // 3. Block customer: ends existing session, prevents login, AND still consumes 1 seat
  const blockRes = await req(`/api/business/customers/${c1.body.customer._id}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ status: 'Inactive' }),
  });
  assert.equal(blockRes.status, 200);

  assert.equal((await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: c1.body.customer.user_id, device_id: 'DEV-C1' }),
  })).status, 401);

  assert.equal((await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: c1.body.customer.user_id, password: 'AliceNew@123' }),
  })).status, 403);

  // Blocked customer STILL counts toward seatsUsed=2, so 3rd still blocked
  assert.equal((await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Charlie', email: `charlie_${ts}@example.com` }),
  })).status, 403);

  // 4. Unblock & Reset password -> ends old sessions & requires password change
  await req(`/api/business/customers/${c1.body.customer._id}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ status: 'Active' }),
  });
  const loginAfterUnblock = await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: c1.body.customer.user_id, password: 'AliceNew@123' }),
  });
  assert.equal(loginAfterUnblock.status, 200);

  const resetCust = await req(`/api/business/customers/${c1.body.customer._id}/reset-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
  });
  assert.equal(resetCust.status, 200);
  assert.ok(resetCust.body.temp_password);
  assert.equal((await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginAfterUnblock.body.token}` },
    body: JSON.stringify({ user_id: c1.body.customer.user_id, device_id: 'DEV-C1' }),
  })).status, 401);

  // 5. Search, filter, pagination, edit, delete frees seat
  const searchRes = await req('/api/business/customers?search=Bob&status=Active&page=1&limit=1', {
    headers: { Authorization: `Bearer ${ownerAToken}` },
  });
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.body.customers.length, 1);
  assert.equal(searchRes.body.customers[0].name, 'Bob');

  // Cross-business isolation: Owner B cannot see or modify Owner A's customer
  const listB = await req('/api/business/customers', { headers: { Authorization: `Bearer ${ownerBToken}` } });
  assert.equal(listB.body.customers.length, 0);
  assert.equal((await req(`/api/business/customers/${c1.body.customer._id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerBToken}` },
    body: JSON.stringify({ name: 'Hacked' }),
  })).status, 404);
  assert.equal((await req(`/api/business/customers/${c1.body.customer._id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${ownerBToken}` },
  })).status, 404);

  // 6. Employee permissions: denied by default (403), allowed when owner grants canManageCustomers
  const emp = await req('/api/business/employees', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Emp', email: `emp_p3_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal(emp.status, 200);
  const empLogin1 = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `emp_p3_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal((await req('/api/business/customers', { headers: { Authorization: `Bearer ${empLogin1.body.token}` } })).status, 403);

  await req(`/api/business/employees/${emp.body.employee_id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ restrictions: { canManageCustomers: true, canViewAnalytics: true } }),
  });
  const empLogin2 = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `emp_p3_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal((await req('/api/business/customers', { headers: { Authorization: `Bearer ${empLogin2.body.token}` } })).status, 200);

  // Deleting c2 frees 1 seat so Charlie can be added
  assert.equal((await req(`/api/business/customers/${c2.body.customer._id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${ownerAToken}` },
  })).status, 200);
  const c3Ok = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Charlie', email: `charlie_${ts}@example.com` }),
  });
  assert.equal(c3Ok.status, 200);
});
