const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startIsolatedTestServer } = require('./test-harness');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

let BASE_URL = '';
let srv = null;

test.before(async () => {
  srv = await startIsolatedTestServer(3193);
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

test('Phase 2: Admin business creation, temp password, seat limits, expiry, suspension & non-admin refusal', async () => {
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
  const ownerEmail = `p2_owner_${ts}@example.com`;

  // 1. Admin creates a business with address, GST, seats=1, devices_per_seat=2, price=4999
  const created = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `Phase2 Studio ${ts}`,
      contact_name: 'Owner P2',
      email: ownerEmail,
      phone: '9876543210',
      address: '123 Studio Lane, Delhi',
      gst_number: '07AAAAA0000A1Z5',
      plan: 'Enterprise',
      seats: 10,
      employee_limit: 1,
      devices_per_seat: 2,
      features: ['Recording', 'Streaming'],
      price: 4999,
      start_date: '2026-12-01',
      expiry_date: '2027-12-01',
    }),
  });
  assert.equal(created.status, 200);
  assert.ok(created.body.temp_password, 'Must return one-time temp_password');
  assert.equal(created.body.password, undefined, 'Must never return password hash');
  assert.equal(created.body.seats, 10);
  assert.equal(created.body.employee_limit, 1);
  assert.equal(created.body.devices_per_seat, 2);
  assert.equal(created.body.price, 4999);

  // 2. Owner signs in with temp password -> must_change_password is true -> blocked on dashboard -> changes password
  const ownerLogin = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: ownerEmail, password: created.body.temp_password }),
  });
  assert.equal(ownerLogin.status, 200);
  assert.equal(ownerLogin.body.account.must_change_password, true);

  const blockedDash = await req('/api/business/dashboard', {
    headers: { Authorization: `Bearer ${ownerLogin.body.token}` },
  });
  assert.equal(blockedDash.status, 403);
  assert.equal(blockedDash.body.code, 'MUST_CHANGE_PASSWORD');

  const changed = await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerLogin.body.token}` },
    body: JSON.stringify({
      current_password: created.body.temp_password,
      new_password: 'OwnerNewPass@123',
    }),
  });
  assert.equal(changed.status, 200);
  const ownerToken = changed.body.token;

  // 3. Non-admin (ownerToken) cannot call admin business management routes (401)
  assert.equal((await req('/api/business-clients', { headers: { Authorization: `Bearer ${ownerToken}` } })).status, 401);
  assert.equal((await req(`/api/business-clients/${created.body._id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ seats: 99 }),
  })).status, 401);

  // 4. Employee limit enforcement (separate from customer seats): employee_limit=1 allows 1st, refuses 2nd
  const emp1 = await req('/api/business/employees', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ name: 'Seat 1', email: `seat1_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal(emp1.status, 200);

  const emp2 = await req('/api/business/employees', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ name: 'Seat 2', email: `seat2_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal(emp2.status, 403);
  assert.equal(emp2.body.code, 'EMPLOYEE_LIMIT_REACHED');

  // Employee signs in so we have an active employee token
  const empLogin = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `seat1_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal(empLogin.status, 200);
  const empToken = empLogin.body.token;

  // 5. Expiry enforcement: Admin sets expiry_date in the past -> creating employee fails (403 PLAN_EXPIRED)
  const expiredPatch = await req(`/api/business-clients/${created.body._id}`, {
    method: 'PATCH',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ seats: 5, expiry_date: '2020-01-01' }),
  });
  assert.equal(expiredPatch.status, 200);

  const empOnExpired = await req('/api/business/employees', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ name: 'After Exp', email: `exp_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal(empOnExpired.status, 403);
  assert.equal(empOnExpired.body.code, 'PLAN_EXPIRED');

  // Renew plan -> succeeds again
  const renewPatch = await req(`/api/business-clients/${created.body._id}`, {
    method: 'PATCH',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ expiry_date: '2028-01-01' }),
  });
  assert.equal(renewPatch.status, 200);

  // 6. Suspension ends sessions for BOTH owner and employees immediately
  const suspendRes = await req(`/api/business-clients/${created.body._id}/status`, {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ status: 'Suspended' }),
  });
  assert.equal(suspendRes.status, 200);

  assert.equal((await req('/api/business/dashboard', { headers: { Authorization: `Bearer ${ownerToken}` } })).status, 403);
  assert.equal((await req('/api/business/dashboard', { headers: { Authorization: `Bearer ${empToken}` } })).status, 403);

  // Reactivate -> old tokens remain invalidated (401 token_version mismatch), fresh login works (200)
  await req(`/api/business-clients/${created.body._id}/status`, {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ status: 'Active' }),
  });
  assert.equal((await req('/api/business/dashboard', { headers: { Authorization: `Bearer ${ownerToken}` } })).status, 401);

  const relogin = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: ownerEmail, password: 'OwnerNewPass@123' }),
  });
  assert.equal(relogin.status, 200);
  const preResetToken = relogin.body.token;

  // 7. Reset owner password: non-admin refused (401), admin gets one-time temp password, old session invalidated, must_change_password=true
  assert.equal((await req(`/api/business-clients/${created.body._id}/reset-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${preResetToken}` },
  })).status, 401);

  const resetRes = await req(`/api/business-clients/${created.body._id}/reset-password`, {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
  });
  assert.equal(resetRes.status, 200);
  assert.ok(resetRes.body.temp_password);

  // Old owner session is immediately invalidated
  assert.equal((await req('/api/business/dashboard', {
    headers: { Authorization: `Bearer ${preResetToken}` },
  })).status, 401);

  // Signing in with temp password requires password change
  const resetLogin = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: ownerEmail, password: resetRes.body.temp_password }),
  });
  assert.equal(resetLogin.status, 200);
  assert.equal(resetLogin.body.account.must_change_password, true);

  // 8. Delete business cleans up business & employees
  const delRes = await req(`/api/business-clients/${created.body._id}`, {
    method: 'DELETE',
    headers: { 'x-admin-token': adminToken },
  });
  assert.equal(delRes.status, 200);
  const empAfterDel = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `seat1_${ts}@example.com`, password: 'EmpPass@123' }),
  });
  assert.equal(empAfterDel.status, 401);
});
