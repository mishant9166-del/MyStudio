const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { startIsolatedTestServer } = require('./test-harness');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

let BASE_URL = '';
let srv = null;

test.before(async () => {
  srv = await startIsolatedTestServer(3195);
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

test('Phase 4: Ed25519 offline token, devices_per_seat limit, owner unlink & self-signup compatibility', async () => {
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
  // Create Business with devices_per_seat = 1
  const biz = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `DesktopCo ${ts}`,
      contact_name: 'Owner D',
      email: `p4_owner_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: 'Pro',
      seats: 5,
      devices_per_seat: 1,
    }),
  });
  assert.equal(biz.status, 200);

  const loginOwner = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `p4_owner_${ts}@example.com`, password: 'OwnerPass@123' }),
  });
  const chOwner = await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginOwner.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  });
  const ownerToken = chOwner.body.token;

  // Add customer
  const cust = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ name: 'Dev Customer', email: `devcust_${ts}@example.com` }),
  });
  assert.equal(cust.status, 200);

  // Customer signs in with User ID + temp password, changes password
  const cLogin = await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: cust.body.customer.user_id, password: cust.body.temp_password }),
  });
  assert.equal(cLogin.status, 200);
  assert.equal(cLogin.body.must_change_password, true);

  const cPw = await req('/v1/auth/password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cLogin.body.token}` },
    body: JSON.stringify({ current_password: cust.body.temp_password, new_password: 'CustNew@123' }),
  });
  assert.equal(cPw.status, 200);
  const custToken = cPw.body.token;

  // 1st device succeeds and returns valid Ed25519 offline_token (72h grace)
  const v1 = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: cust.body.customer.user_id, device_id: 'DEV-1', software_version: '1.0.0' }),
  });
  assert.equal(v1.status, 200);
  assert.equal(v1.body.status, 'Active');
  assert.ok(v1.body.offline_token && v1.body.public_key);

  const [dataB64, sigB64] = v1.body.offline_token.split('.');
  const sigValid = crypto.verify(null, Buffer.from(dataB64), v1.body.public_key, Buffer.from(sigB64, 'base64url'));
  assert.equal(sigValid, true, 'Ed25519 signature must verify');
  const payload = JSON.parse(Buffer.from(dataB64, 'base64url').toString('utf8'));
  assert.equal(payload.grace_until - payload.issued_at, 72 * 60 * 60 * 1000);

  // Tampered payload fails Ed25519 verification
  const tamperedB64 = Buffer.from(JSON.stringify({ ...payload, status: 'Active', grace_until: payload.grace_until + 999999 })).toString('base64url');
  assert.equal(crypto.verify(null, Buffer.from(tamperedB64), v1.body.public_key, Buffer.from(sigB64, 'base64url')), false);

  // 2nd device refused due to devices_per_seat = 1
  const v2 = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: cust.body.customer.user_id, device_id: 'DEV-2', software_version: '1.0.0' }),
  });
  assert.equal(v2.status, 200);
  assert.equal(v2.body.status, 'DEVICE_LIMIT_REACHED');

  // Owner lists and unlinks DEV-1 -> DEV-2 now succeeds
  const devList = await req(`/api/business/customers/${cust.body.customer._id}/devices`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(devList.status, 200);
  assert.equal(devList.body.devices.length, 1);
  assert.equal(devList.body.devices[0].device_id, 'DEV-1');

  const unlink = await req('/api/business/devices/DEV-1', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(unlink.status, 200);

  const v2After = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: cust.body.customer.user_id, device_id: 'DEV-2', software_version: '1.0.0' }),
  });
  assert.equal(v2After.status, 200);
  assert.equal(v2After.body.status, 'Active');

  // Self-signup user continues working as before
  const selfReg = await req('/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: `self_p4_${ts}@example.com`, password: 'SelfPass@123', name: 'Self P4' }),
  });
  assert.equal(selfReg.status, 200);
  const selfVer = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${selfReg.body.token}` },
    body: JSON.stringify({ user_id: selfReg.body.user_id, device_id: 'DEV-SELF' }),
  });
  assert.equal(selfVer.status, 200);
  assert.equal(selfVer.body.status, 'No License');
  assert.equal(selfVer.body.account_status, 'Active');
  assert.ok(selfVer.body.offline_token);
});
