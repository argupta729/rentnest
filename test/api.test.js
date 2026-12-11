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
let propertyId;

const listing = {
    title: 'Integration Garden ' + run, description: 'A synthetic test listing.',
    rent: 32000.50, city: 'Pune', location: 'Koregaon Park',
    property_type: 'Apartment', bedrooms: 2, area_sqft: 980,
};

async function request(path, { method = 'GET', body, session, source = origin, csrf = session?.csrf } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') headers.Origin = source;
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (session?.cookie) headers.Cookie = session.cookie;
    const response = await fetch(url + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null;
    return { status: response.status, data, cookie: response.headers.get('set-cookie') };
}

async function account(name, role) {
    const body = { name, email: email(name), password, role };
    assert.equal((await request('/auth/register', { method: 'POST', body })).status, 201);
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
        if (url) {
            const emails = [email('owner'), email('other'), email('tenant')];
            await pool.execute('DELETE p FROM properties p JOIN users u ON p.owner_id = u.id WHERE u.email IN (?, ?, ?)', emails);
            await pool.execute('DELETE FROM users WHERE email IN (?, ?, ?)', emails);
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
    assert.equal((await request('/auth/register', { method: 'POST', body: { name: 'Duplicate', email: email('owner').toUpperCase(), password } })).status, 409);
});

test('authentication rejects invalid login and cross-origin writes and restores the cookie session', async () => {
    assert.equal((await request('/auth/login', { method: 'POST', source: 'https://example.test', body: { email: email('owner'), password } })).status, 403);
    assert.equal((await request('/auth/login', { method: 'POST', body: { email: email('owner'), password: 'incorrect' } })).status, 401);
    assert.equal((await request('/auth/session')).status, 401);
    const result = await request('/auth/session', { session: owner });
    assert.equal(result.data.user.id, owner.user.id);
    assert.equal(result.data.csrfToken, owner.csrf);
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
    assert.equal((await request('/properties/' + propertyId)).data.property.title, listing.title);
    assert.equal((await request('/properties?page=-1')).status, 400);
    assert.equal((await request('/properties?property_type=Castle')).status, 400);
});

test('owner-only reads and changes enforce object ownership', async () => {
    const item = '/properties/' + propertyId;
    assert.equal((await request('/properties/mine', { session: tenant })).status, 403);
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

test('logout revokes the cookie and expired server sessions are rejected', async () => {
    const logout = await request('/auth/logout', { method: 'POST', session: tenant });
    assert.equal(logout.status, 204);
    assert.match(logout.cookie, /Expires=/);
    assert.equal((await request('/auth/session', { session: tenant })).status, 401);
    await pool.execute('UPDATE sessions SET expires_at = CURRENT_TIMESTAMP WHERE user_id = ?', [other.user.id]);
    assert.equal((await request('/auth/session', { session: other })).status, 401);
});
