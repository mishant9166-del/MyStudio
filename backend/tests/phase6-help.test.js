const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startIsolatedTestServer } = require('./test-harness');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

let BASE_URL = '';
let srv = null;

test.before(async () => {
  srv = await startIsolatedTestServer(3197);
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

test('Phase 6: Help Center articles CRUD + search, private business tickets, screenshot validation, talk-to-a-person & admin replies', async () => {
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
      company_name: `HelpCo A ${ts}`,
      contact_name: 'Owner A',
      email: `p6_a_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: 'Pro',
      seats: 5,
      devices_per_seat: 2,
    }),
  });
  assert.equal(bizA.status, 200);

  const bizB = await req('/api/business-clients', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      company_name: `HelpCo B ${ts}`,
      contact_name: 'Owner B',
      email: `p6_b_${ts}@example.com`,
      password: 'OwnerPass@123',
      plan: 'Pro',
      seats: 5,
      devices_per_seat: 2,
    }),
  });
  assert.equal(bizB.status, 200);

  const loginA = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `p6_a_${ts}@example.com`, password: 'OwnerPass@123' }),
  });
  assert.equal(loginA.status, 200);
  const tokenA = (await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginA.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  })).body.token;

  const loginB = await req('/api/business/login', {
    method: 'POST',
    body: JSON.stringify({ email: `p6_b_${ts}@example.com`, password: 'OwnerPass@123' }),
  });
  assert.equal(loginB.status, 200);
  const tokenB = (await req('/api/business/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginB.body.token}` },
    body: JSON.stringify({ current_password: 'OwnerPass@123', new_password: 'OwnerNew@123' }),
  })).body.token;

  // 1. Admin HelpArticle CRUD + search
  const createdArt = await req('/api/admin/help-articles', {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({
      title: `Chroma Key Setup ${ts}`,
      category: 'Studio',
      content: 'Enable Chroma Key in the Virtual Background panel.',
      published: true,
    }),
  });
  assert.equal(createdArt.status, 200);
  const articleId = createdArt.body._id;

  const searchRes = await req(`/api/help-articles?search=${encodeURIComponent(`Chroma Key Setup ${ts}`)}`);
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.body.length, 1);

  const updateArt = await req(`/api/admin/help-articles/${articleId}`, {
    method: 'PUT',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ title: `Chroma Key Updated ${ts}`, published: false }),
  });
  assert.equal(updateArt.status, 200);

  const unpublishedSearch = await req(`/api/help-articles?search=${encodeURIComponent(`Chroma Key Updated ${ts}`)}`);
  assert.equal(unpublishedSearch.status, 200);
  assert.equal(unpublishedSearch.body.length, 0);

  const delArt = await req(`/api/admin/help-articles/${articleId}`, {
    method: 'DELETE',
    headers: { 'x-admin-token': adminToken },
  });
  assert.equal(delArt.status, 200);

  // 2. Screenshot validation: reject invalid MIME and >2MB
  const badMime = await req('/api/business/tickets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      subject: 'Bad attachment MIME',
      body: 'Testing PDF rejection',
      attachment: {
        filename: 'doc.pdf',
        mime_type: 'application/pdf',
        data_url: 'data:application/pdf;base64,JVBERi0xLjQK',
      },
    }),
  });
  assert.equal(badMime.status, 400);

  const oversizedB64 = Buffer.alloc(2 * 1024 * 1024 + 100, 65).toString('base64');
  const tooBig = await req('/api/business/tickets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      subject: 'Oversized attachment',
      body: 'Testing size limit',
      attachment: {
        filename: 'huge.png',
        mime_type: 'image/png',
        data_url: `data:image/png;base64,${oversizedB64}`,
      },
    }),
  });
  assert.equal(tooBig.status, 400);

  // 3. Valid ticket with PNG <= 2MB and talk_to_person: true
  const validPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const createdTicket = await req('/api/business/tickets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      subject: `Need help with recording ${ts}`,
      category: 'Technical',
      body: 'Attached screenshot of the audio panel.',
      talk_to_person: true,
      attachment: {
        filename: 'screen.png',
        mime_type: 'image/png',
        data_url: `data:image/png;base64,${validPngB64}`,
      },
    }),
  });
  assert.equal(createdTicket.status, 200);
  const ticketId = createdTicket.body._id;
  assert.equal(createdTicket.body.talk_to_person, true);
  assert.equal(createdTicket.body.status, 'Open');

  // 4. Cross-business ticket privacy
  const listB = await req('/api/business/tickets', {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  assert.equal(listB.status, 200);
  assert.equal(listB.body.some((t) => t._id === ticketId), false);

  const replyB = await req(`/api/business/tickets/${ticketId}/reply`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenB}` },
    body: JSON.stringify({ body: 'Should be rejected' }),
  });
  assert.equal(replyB.status, 404);

  // 5. Admin filters talk_to_person, replies, and updates status
  const adminList = await req('/api/admin/tickets?talk_to_person=true', {
    headers: { 'x-admin-token': adminToken },
  });
  assert.equal(adminList.status, 200);
  assert.ok(adminList.body.some((t) => t._id === ticketId));

  const adminReply = await req(`/api/admin/tickets/${ticketId}/reply`, {
    method: 'POST',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ body: 'Please check your microphone sample rate.' }),
  });
  assert.equal(adminReply.status, 200);
  assert.equal(adminReply.body.messages.length, 2);

  const statusUpdate = await req(`/api/admin/tickets/${ticketId}/status`, {
    method: 'PATCH',
    headers: { 'x-admin-token': adminToken },
    body: JSON.stringify({ status: 'Resolved' }),
  });
  assert.equal(statusUpdate.status, 200);
  assert.equal(statusUpdate.body.status, 'Resolved');

  const listA = await req('/api/business/tickets', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(listA.status, 200);
  const ticketA = listA.body.find((t) => t._id === ticketId);
  assert.ok(ticketA);
  assert.equal(ticketA.status, 'Resolved');
  assert.equal(ticketA.messages.length, 2);
});
