const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
require('dotenv').config({ quiet: true });

process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('API tests require the RentNest test database');

const app = require('../app');
const pool = require('../config/db');
const migrate = require('../scripts/migrate');
const { origin } = require('../config/env');

const run = randomUUID();
const password = randomUUID();
const email = role => role + '.' + run + '@rentnest.example';
let server;
let url;
let owner;
let other;
let tenant;
let otherTenant;
let propertyId;
const createdAccounts = [];

const listing = {
    title: 'Integration Garden ' + run, description: 'A synthetic test listing.',
    rent: 32000.50, city: 'Pune', location: 'Koregaon Park',
    property_type: 'Apartment', bedrooms: 2, area_sqft: 980,
};

async function request(path, { method = 'GET', body, session, source = origin, csrf = session?.csrf } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && source !== null) headers.Origin = source;
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (session?.cookie) headers.Cookie = session.cookie;
    const response = await fetch(url + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null;
    return { status: response.status, data, cookie: response.headers.get('set-cookie'), headers: response.headers };
}

async function account(name, role) {
    const body = { name, email: email(name), password, role };
    assert.equal((await request('/auth/register', { method: 'POST', body })).status, 201);
    createdAccounts.push(body.email);
    const login = await request('/auth/login', { method: 'POST', body });
    assert.equal(login.status, 200);
    assert.match(login.cookie, /HttpOnly/i);
    assert.match(login.cookie, /SameSite=Lax/i);
    assert.equal(login.data.token, undefined);
    return { cookie: login.cookie.split(';')[0], csrf: login.data.csrfToken, user: login.data.user };
}

before(async () => {
    await migrate();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + server.address().port + '/api';
});

after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    try {
        if (createdAccounts.length) {
            await pool.query('DELETE p FROM properties p JOIN users u ON p.owner_id = u.id WHERE u.email IN (?)', [createdAccounts]);
            await pool.query('DELETE FROM users WHERE email IN (?)', [createdAccounts]);
        }
    } finally {
        await pool.end();
    }
});

test('readiness, validation and signup with role allowlist', async () => {
    assert.equal((await request('/health')).status, 200);
    assert.equal((await request('/ready')).status, 200);
    assert.equal((await request('/auth/register', { method: 'POST', body: { name: 'Invalid', email: email('bad'), password, role: 'admin' } })).status, 400);
    owner = await account('owner', 'owner');
    other = await account('other', 'owner');
    tenant = await account('tenant', 'tenant');
    otherTenant = await account('other-tenant', 'tenant');
    assert.equal((await request('/auth/register', { method: 'POST', body: { name: 'Duplicate', email: email('owner').toUpperCase(), password } })).status, 409);
});

test('authentication rejects invalid login and cross-origin writes and restores the cookie session', async () => {
    assert.equal((await request('/auth/login', { method: 'POST', source: 'https://example.test', body: { email: email('owner'), password } })).status, 403);
    assert.equal((await request('/auth/login', { method: 'POST', body: { email: email('owner'), password: 'incorrect' } })).status, 401);
    assert.equal((await request('/auth/session')).status, 401);
    const result = await request('/auth/session', { session: owner });
    assert.equal(result.data.user.id, owner.user.id);
    assert.equal(result.data.csrfToken, owner.csrf);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(result.headers.get('access-control-allow-origin'), null);
    assert.equal((await request('/auth/session', { session: { cookie: 'rentnest_session=invalid' } })).status, 401);
});

test('account and session writes require an origin and the current session CSRF token', async () => {
    const creds = { email: email('owner'), password };
    assert.equal((await request('/auth/login', { method: 'POST', body: creds, source: null })).status, 403);
    assert.equal((await request('/auth/register', { method: 'POST', body: creds, source: null })).status, 403);
    assert.equal((await request('/auth/logout', { method: 'POST', session: owner, csrf: other.csrf })).status, 403);
    assert.equal((await request('/auth/logout', { method: 'POST', session: owner, source: 'https://example.test' })).status, 403);
    assert.equal((await request('/auth/session', { session: owner })).status, 200);
});

test('owner creates a listing with validated input and anonymous visitors can search and open it', async () => {
    assert.equal((await request('/properties', { method: 'POST', body: listing })).status, 401);
    assert.equal((await request('/properties', { method: 'POST', session: tenant, body: listing })).status, 403);
    assert.equal((await request('/properties', { method: 'POST', session: owner, csrf: '', body: listing })).status, 403);
    assert.equal((await request('/properties', { method: 'POST', session: owner, body: { ...listing, rent: -1 } })).status, 400);
    const created = await request('/properties', { method: 'POST', session: owner, body: { ...listing, owner_id: other.user.id } });
    assert.equal(created.status, 201);
    propertyId = created.data.id;
    const filtered = await request('/properties?city=Pune&property_type=Apartment&q=' + run);
    assert.deepEqual(filtered.data.data.map(row => row.id), [propertyId]);
    const details = (await request('/properties/' + propertyId)).data.property;
    assert.equal(details.title, listing.title);
    assert.equal(details.owner_id, undefined);
    assert.equal(details.published, undefined);
    assert.equal((await request('/properties?page=-1')).status, 400);
    assert.equal((await request('/properties?property_type=Castle')).status, 400);
    assert.equal((await request('/properties?page=1&page=2')).status, 400);
});

test('owner-only reads and changes enforce object ownership', async () => {
    const item = '/properties/' + propertyId;
    assert.equal((await request('/properties/mine', { session: tenant })).status, 403);
    assert.deepEqual((await request('/properties/mine', { session: other })).data.data, []);
    assert.equal((await request('/properties/mine/' + propertyId, { session: other })).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: other, body: listing })).status, 404);
    assert.equal((await request(item + '/publication', { method: 'PATCH', session: other, body: { published: false } })).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, title: 'Updated ' + run } })).status, 204);
    assert.equal((await request('/properties/mine', { session: owner })).data.data[0].title, 'Updated ' + run);
});

test('tenant saves and removes listings and unpublished homes disappear from public and saved views', async () => {
    const save = '/properties/saved/' + propertyId;
    assert.equal((await request(save, { method: 'PUT', session: owner })).status, 403);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 204);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 204);
    assert.deepEqual((await request('/properties/saved', { session: tenant })).data.data.map(row => row.id), [propertyId]);
    assert.deepEqual((await request('/properties/saved', { session: otherTenant })).data.data, []);
    assert.equal((await request(save, { method: 'DELETE', session: otherTenant })).status, 204);
    assert.equal((await request('/properties/saved', { session: tenant })).data.data.length, 1);
    assert.equal((await request(save, { method: 'DELETE', session: tenant })).status, 204);
    assert.deepEqual((await request('/properties/saved', { session: tenant })).data.data, []);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 204);
    const publication = '/properties/' + propertyId + '/publication';
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: false } })).status, 204);
    assert.equal((await request('/properties/' + propertyId)).status, 404);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 404);
    assert.deepEqual((await request('/properties/saved', { session: tenant })).data.data, []);
    assert.equal((await request('/properties/mine/' + propertyId, { session: owner })).data.property.published, 0);
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: true } })).status, 204);
    assert.equal((await request('/properties/' + propertyId)).status, 200);
});

test('drafts stay private when edited and unsupported image URLs are rejected', async () => {
    const body = { ...listing, title: 'Draft ' + run, published: false };
    assert.equal((await request('/properties', { method: 'POST', session: owner, body: {
        ...body, image: 'http://example.test/home.jpg',
    } })).status, 400);
    const draft = await request('/properties', { method: 'POST', session: owner, body });
    assert.equal(draft.status, 201);
    const item = '/properties/' + draft.data.id;
    assert.equal((await request(item)).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, title: 'Draft edit ' + run } })).status, 204);
    assert.equal((await request(item)).status, 404);
    assert.equal((await request('/properties/mine/' + draft.data.id, { session: owner })).data.property.published, 0);
    assert.equal((await request(item + '/publication', { method: 'PATCH', session: owner, body: { published: 'yes' } })).status, 400);
    assert.equal((await request(item + '/publication', { method: 'PATCH', session: owner, body: { published: true } })).status, 204);
    assert.equal((await request(item)).data.property.title, 'Draft edit ' + run);
});

test('catalogue pagination is bounded, stable and retains the filter total', async () => {
    for (let index = 0; index < 13; index++) {
        const created = await request('/properties', { method: 'POST', session: owner, body: {
            ...listing, title: 'Page ' + run + ' ' + index,
        } });
        assert.equal(created.status, 201);
    }
    const catalogue = '/properties?q=Page%20' + run;
    const first = (await request(catalogue)).data;
    const second = (await request(catalogue + '&page=2')).data;
    const beyond = (await request(catalogue + '&page=3')).data;
    assert.equal(first.total, 13);
    assert.equal(first.count, 12);
    assert.equal(second.total, 13);
    assert.equal(second.count, 1);
    assert.ok(first.data.at(-1).id > second.data[0].id);
    assert.equal(beyond.total, 13);
    assert.deepEqual(beyond.data, []);
});

test('catalogue combines rent, bedroom and furnishing filters and sorts real prices', async () => {
    const fixtures = [
        { rent: 14000, bedrooms: 0, furnishing: 'Furnished', amenities: ['Balcony', 'Lift'] },
        { rent: 12000, bedrooms: 0, furnishing: 'Furnished', amenities: ['Parking'] },
        { rent: 16000, bedrooms: 2, furnishing: 'Unfurnished', amenities: [] },
    ];
    const items = [];
    for (const features of fixtures) {
        const created = await request('/properties', { method: 'POST', session: owner,
            body: { ...listing, ...features, title: 'Filter ' + run } });
        assert.equal(created.status, 201);
        items.push(created.data.id);
    }
    const term = '/properties?q=Filter%20' + run;
    const filters = term + '&min_rent=10000&max_rent=15000&bedrooms=0&furnishing=Furnished';
    assert.deepEqual((await request(filters + '&sort=price_asc')).data.data.map(row => row.id), [items[1], items[0]]);
    assert.deepEqual((await request(filters + '&sort=price_desc')).data.data.map(row => row.id), [items[0], items[1]]);
    assert.deepEqual((await request(term + '&sort=newest')).data.data.map(row => row.id), items.toReversed());
    for (const suffix of ['&min_rent=20000&max_rent=10000', '&bedrooms=-1', '&min_rent=1.005', '&sort=invalid', '&furnishing=unknown']) {
        assert.equal((await request(term + suffix)).status, 400);
    }
    const item = '/properties/' + items[0];
    assert.deepEqual((await request(item)).data.property.amenities, ['Balcony', 'Lift']);
    assert.equal((await request(item, { method: 'PUT', session: other, body: { ...listing, amenities: ['Gym'] } })).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, amenities: ['Unknown'] } })).status, 400);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, furnishing: null } })).status, 204);
    const edited = (await request(item)).data.property;
    assert.deepEqual(edited.amenities, ['Balcony', 'Lift']);
    assert.equal(edited.furnishing, null);
});

test('inquiries can be sent and replied to only by the tenant and listing owner', async () => {
    const path = '/inquiries/property/' + propertyId;
    const message = 'Can I schedule a viewing for this home?';
    const reply = 'Yes, please suggest a suitable weekday.';
    assert.equal((await request('/inquiries')).status, 401);
    assert.equal((await request(path, { method: 'POST', session: owner, body: { message } })).status, 403);
    assert.equal((await request(path, { method: 'POST', session: tenant, csrf: otherTenant.csrf, body: { message } })).status, 403);
    assert.equal((await request(path, { method: 'POST', session: tenant, body: { message: 'Short' } })).status, 400);
    assert.equal((await request('/inquiries/property/invalid', { method: 'POST', session: tenant, body: { message } })).status, 404);
    const [first, second] = await Promise.all([
        request(path, { method: 'POST', session: tenant, body: { message } }),
        request(path, { method: 'POST', session: tenant, body: { message } }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [201, 409]);
    const inquiryId = (first.status === 201 ? first : second).data.id;
    const ownStatus = await request(path, { session: tenant });
    assert.equal(ownStatus.headers.get('cache-control'), 'no-store');
    assert.equal(ownStatus.data.inquiry.id, inquiryId);
    assert.equal((await request(path, { session: otherTenant })).data.inquiry, null);
    assert.deepEqual((await request('/inquiries', { session: other })).data.data, []);
    assert.deepEqual((await request('/inquiries', { session: otherTenant })).data.data, []);
    const inbox = await request('/inquiries', { session: owner });
    assert.equal(inbox.data.data[0].message, message);
    assert.equal(inbox.data.data[0].tenant_name, 'tenant');
    assert.equal((await request('/properties/mine', { session: owner })).data.stats.awaitingReply, 1);
    assert.equal((await request('/properties/mine', { session: other })).data.stats.awaitingReply, 0);
    const responsePath = '/inquiries/' + inquiryId + '/reply';
    assert.equal((await request(responsePath, { method: 'POST', session: other, body: { message: reply } })).status, 404);
    assert.equal((await request(responsePath, { method: 'POST', session: tenant, body: { message: reply } })).status, 403);
    assert.equal((await request(responsePath, { method: 'POST', session: owner, body: { message: 'Short' } })).status, 400);
    const publication = '/properties/' + propertyId + '/publication';
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: false } })).status, 204);
    assert.equal((await request(path, { method: 'POST', session: otherTenant, body: { message } })).status, 404);
    assert.equal((await request(responsePath, { method: 'POST', session: owner, body: { message: reply } })).status, 204);
    assert.equal((await request(responsePath, { method: 'POST', session: owner, body: { message: reply } })).status, 409);
    const history = (await request('/inquiries', { session: tenant })).data.data[0];
    assert.equal(history.reply, reply);
    assert.ok(history.replied_at);
    assert.equal(history.published, 0);
    assert.equal(history.tenant_name, undefined);
    assert.equal((await request('/properties/mine', { session: owner })).data.stats.awaitingReply, 0);
});

test('private listing, saved home and inquiry pages are bounded and scoped', async () => {
    const first = (await request('/properties/mine', { session: owner })).data;
    const next = (await request('/properties/mine?page=2', { session: owner })).data;
    assert.equal(first.data.length, 12);
    assert.ok(next.data.length > 0);
    assert.equal(first.total, next.total);
    assert.equal(first.stats.total, first.total);
    assert.ok(first.stats.published < first.stats.total);
    const ids = [...first.data, ...next.data].filter(row => row.published).slice(0, 13).map(row => row.id);
    assert.equal(ids.length, 13);
    for (const id of ids) {
        assert.equal((await request('/properties/saved/' + id, { method: 'PUT', session: tenant })).status, 204);
        assert.equal((await request('/inquiries/property/' + id, {
            method: 'POST', session: tenant, body: { message: 'Could we schedule a viewing next week?' },
        })).status, 201);
    }
    assert.equal((await request('/properties/saved', { session: tenant })).data.data.length, 12);
    assert.equal((await request('/properties/saved?page=2', { session: tenant })).data.data.length, 1);
    assert.deepEqual((await request('/properties/saved-status?ids=' + ids.at(-1), { session: tenant })).data.ids, [ids.at(-1)]);
    assert.deepEqual((await request('/properties/saved-status?ids=' + ids.at(-1), { session: otherTenant })).data.ids, []);
    assert.equal((await request('/properties/saved-status?ids=' + ids.join(','), { session: tenant })).status, 400);
    assert.equal((await request('/inquiries', { session: owner })).data.data.length, 12);
    assert.equal((await request('/inquiries?page=2', { session: tenant })).data.data.length, 2);
    assert.equal((await request('/inquiries?page=0', { session: tenant })).status, 400);
});

test('logout revokes the cookie and expired server sessions are rejected', async () => {
    const logout = await request('/auth/logout', { method: 'POST', session: tenant });
    assert.equal(logout.status, 204);
    assert.match(logout.cookie, /Expires=/);
    assert.equal((await request('/auth/session', { session: tenant })).status, 401);
    await pool.execute('UPDATE sessions SET expires_at = CURRENT_TIMESTAMP WHERE user_id = ?', [other.user.id]);
    assert.equal((await request('/auth/session', { session: other })).status, 401);
});

test('repeated invalid sign-in attempts reach the configured rate limit', async () => {
    let response;
    for (let attempt = 0; attempt <= 20; attempt++) {
        response = await request('/auth/login', { method: 'POST', body: {} });
        if (response.status === 429) break;
        assert.equal(response.status, 400);
    }
    assert.equal(response.status, 429);
    assert.ok(response.headers.has('retry-after'));
});
