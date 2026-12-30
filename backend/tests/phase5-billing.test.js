const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startIsolatedTestServer } = require('./test-harness');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

let BASE_URL = '';
let srv = null;

test.before(async () => {
  srv = await startIsolatedTestServer(3196);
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

test('Phase 5: Owner plans, customer subscriptions (pause/renew/cancel/expiry), billing, sequential invoices & downloads', async () => {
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
  const bizA = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `BillCo A ${ts}`,
      contact_name: 'Owner A',
      email: `p5_a_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: 'Pro',
      seats: 5,
      devices_per_seat: 2,
      features: ['Recording', 'Streaming'],
    }),
  });
  const bizB = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `BillCo B ${ts}`,
      contact_name: 'Owner B',
      email: `p5_b_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: 'Pro',
      seats: 5,
    }),
  });

  const loginA = await req('/api/business/login', { method: 'POST', body: JSON.stringify({ email: `p5_a_${ts}@example.com`, password: 'OwnerPass@123' }) });
  const ownerAToken = (await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginA.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  })).body.token;

  const loginB = await req('/api/business/login', { method: 'POST', body: JSON.stringify({ email: `p5_b_${ts}@example.com`, password: 'OwnerPass@123' }) });
  const ownerBToken = (await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginB.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  })).body.token;

  // 1. Owner plan limits enforced on server
  const badPlan = await req('/api/business/plans', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'TooManyDevs', duration_days: 30, price: 500, device_limit: 5, features: ['Recording'] }),
  });
  assert.equal(badPlan.status, 403);
  assert.equal(badPlan.body.code, 'DEVICE_LIMIT_EXCEEDS_PLAN');

  const badFeat = await req('/api/business/plans', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'BadFeat', duration_days: 30, price: 500, device_limit: 1, features: ['ForbiddenFeature'] }),
  });
  assert.equal(badFeat.status, 403);
  assert.equal(badFeat.body.code, 'FEATURE_NOT_ALLOWED');

  const okPlan = await req('/api/business/plans', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Student 1d', duration_days: 1, price: 499, device_limit: 1, features: ['Recording'] }),
  });
  assert.equal(okPlan.status, 200);

  // 2. Add customer, assign subscription -> Active -> Pause -> Renew -> Cancel enforced on /v1/verify-license
  const cust = await req('/api/business/customers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ name: 'Sub Cust', email: `subcust_${ts}@example.com` }),
  });
  const cLogin = await req('/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email_or_phone: cust.body.customer.user_id, password: cust.body.temp_password }),
  });
  const custToken = (await req('/v1/auth/password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cLogin.body.token}` },
    body: JSON.stringify({ current_password: cust.body.temp_password, new_password: 'CustNew@123' }),
  })).body.token;

  const sub = await req('/api/business/subscriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ customer_id: cust.body.customer._id, plan_id: okPlan.body._id }),
  });
  assert.equal(sub.status, 200);

  // Expiry reminder present (duration_days=5 <= 7 days)
  const subsList = await req('/api/business/subscriptions', { headers: { Authorization: `Bearer ${ownerAToken}` } });
  assert.equal(subsList.body.reminders.length, 1);

  const vActive = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: cust.body.customer.user_id, device_id: 'DEV-SUB-1' }),
  });
  assert.equal(vActive.body.status, 'Active');
  // 72h offline grace must never go past subscription expiry_date
  const [tokB64] = vActive.body.offline_token.split('.');
  const tokPayload = JSON.parse(Buffer.from(tokB64, 'base64url').toString('utf8'));
  const expEnd = new Date(sub.body.expiry_date);
  expEnd.setUTCHours(23, 59, 59, 999);
  assert.ok(tokPayload.grace_until <= expEnd.getTime(), 'grace_until must not exceed expiry_date');
  assert.ok(tokPayload.grace_until < tokPayload.issued_at + 72 * 60 * 60 * 1000, '1-day sub grace_until must be < 72h');

  // Pause subscription -> /v1/verify-license refuses (Inactive / Paused)
  await req(`/api/business/subscriptions/${sub.body._id}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ status: 'Paused' }),
  });
  const vPaused = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: cust.body.customer.user_id, device_id: 'DEV-SUB-1' }),
  });
  assert.equal(vPaused.body.status, 'Inactive');
  assert.equal(vPaused.body.plan_status, 'Paused');

  // Renew -> Active again
  await req(`/api/business/subscriptions/${sub.body._id}/renew`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ duration_days: 30 }),
  });
  const vRenewed = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: cust.body.customer.user_id, device_id: 'DEV-SUB-1' }),
  });
  assert.equal(vRenewed.body.status, 'Active');

  // Cancel subscription -> /v1/verify-license returns Cancelled
  await req(`/api/business/subscriptions/${sub.body._id}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ status: 'Cancelled' }),
  });
  const vCancelled = await req('/v1/verify-license', {
    method: 'POST',
    headers: { Authorization: `Bearer ${custToken}` },
    body: JSON.stringify({ user_id: cust.body.customer.user_id, device_id: 'DEV-SUB-1' }),
  });
  assert.equal(vCancelled.body.status, 'Inactive');
  assert.equal(vCancelled.body.plan_status, 'Cancelled');

  // 3. Billing request -> Admin approves -> Invoice 1 has NO GST when BillingSettings blank
  const billReq = await req('/api/business/billing-requests', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerAToken}` },
    body: JSON.stringify({ type: 'extra_seats', requested_seats: 3, notes: 'Growing team' }),
  });
  assert.equal(billReq.status, 200);

  const approve = await req(`/api/admin/billing-requests/${billReq.body._id}/approve`, {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ amount: 1500, payment_method: 'Bank Transfer', payment_reference: 'UTR-1' }),
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.body.business.seats, 8);
  assert.match(approve.body.invoice.invoice_number, /^INV-\d{4}-0001$/);
  assert.equal(approve.body.invoice.tax_amount, 0);

  // Admin fills BillingSettings with GST & 18% -> Invoice 2 includes 18% GST and sequential number 0002
  await req('/api/admin/billing-settings', {
    method: 'PUT',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ company_name: 'MyStudio Pvt Ltd', gst_number: '27AAAAA0000A1Z5', tax_rate_percent: 18 }),
  });
  const inv2 = await req('/api/admin/invoices', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ business_id: bizA.body.client_id, description: 'Manual Topup', amount: 1000 }),
  });
  assert.equal(inv2.status, 200);
  assert.match(inv2.body.invoice_number, /^INV-\d{4}-0002$/);
  assert.equal(inv2.body.tax_amount, 180);
  assert.equal(inv2.body.total, 1180);

  // Issued Invoice 1 must remain unchanged after BillingSettings was updated
  const aBillingAfter = await req('/api/business/billing', { headers: { Authorization: `Bearer ${ownerAToken}` } });
  const inv1Saved = aBillingAfter.body.invoices.find((i) => i.invoice_number === approve.body.invoice.invoice_number);
  assert.equal(inv1Saved.seller_name, '');
  assert.equal(inv1Saved.seller_gst, '');
  assert.equal(inv1Saved.tax_amount, 0);

  // 4. Isolation: Business B sees 0 plans, 0 subscriptions, 0 invoices
  const bPlans = await req('/api/business/plans', { headers: { Authorization: `Bearer ${ownerBToken}` } });
  assert.equal(bPlans.body.length, 0);
  const bBilling = await req('/api/business/billing', { headers: { Authorization: `Bearer ${ownerBToken}` } });
  assert.equal(bBilling.body.invoices.length, 0);
  assert.equal(bBilling.body.requests.length, 0);

  // 5. Downloads reports real version & unsigned status, and streams real installer files
  const distDir = path.join(__dirname, '../../desktop/dist');
  fs.mkdirSync(distDir, { recursive: true });
  const tmpInstaller = path.join(distDir, `MyStudio-Test-${ts}.zip`);
  fs.writeFileSync(tmpInstaller, 'PK_DUMMY_INSTALLER_BYTES');
  try {
    const dl = await req('/api/business/downloads', { headers: { Authorization: `Bearer ${ownerAToken}` } });
    assert.equal(dl.status, 200);
    assert.ok(dl.body.version);
    const found = dl.body.installers.find((i) => i.filename === `MyStudio-Test-${ts}.zip`);
    assert.ok(found && found.signed === false && found.downloadable === true);

    const dlFileRes = await fetch(`${BASE_URL}/api/business/downloads/file/${encodeURIComponent(found.filename)}`, {
      headers: { Authorization: `Bearer ${ownerAToken}` },
    });
    assert.equal(dlFileRes.status, 200);
    assert.equal(await dlFileRes.text(), 'PK_DUMMY_INSTALLER_BYTES');
  } finally {
    try { fs.unlinkSync(tmpInstaller); } catch {}
  }
});
