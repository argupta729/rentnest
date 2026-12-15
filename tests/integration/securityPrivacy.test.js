const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readdirSync, readFileSync, statSync } = require('node:fs');
const { once } = require('node:events');
const path = require('node:path');
const { after, before, test } = require('node:test');
require('dotenv').config({ quiet: true });

process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('Security tests require the RentNest test database');

const app = require('../../backend/src/app');
const pool = require('../../backend/src/config/db');
const migrate = require('../../scripts/migrate');
const { origin, projectRoot } = require('../../backend/src/config/env');

const run = randomUUID();
const password = 'SecurityTestPassword!' + run;
const ownerEmail = 'sec-owner.' + run + '@rentnest.example';
let server;
let baseUrl;
let apiUrl;

function walkFiles(dir) {
    const out = [];
    for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...walkFiles(full));
        else out.push(full);
    }
    return out;
}

before(async () => {
    await migrate();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = 'http://127.0.0.1:' + server.address().port;
    apiUrl = baseUrl + '/api';
});

after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    try {
        await pool.execute('DELETE FROM users WHERE email = ?', [ownerEmail]);
    } finally {
        await pool.end();
    }
});

test('auth status and session responses expose no password hashes, tokens, or secrets', async () => {
    const anonStatus = await fetch(apiUrl + '/auth/status');
    assert.equal(anonStatus.status, 200);
    assert.equal(anonStatus.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await anonStatus.json(), { authenticated: false });

    const invalidStatus = await fetch(apiUrl + '/auth/status', {
        headers: { Cookie: 'rentnest_session=invalid.jwt.token' },
    });
    assert.equal(invalidStatus.status, 200);
    assert.deepEqual(await invalidStatus.json(), { authenticated: false });

    const register = await fetch(apiUrl + '/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ name: 'Security Owner', email: ownerEmail, password, role: 'owner' }),
    });
    assert.equal(register.status, 201);
    const registerBody = await register.text();
    assert.ok(!registerBody.includes(password));
    assert.ok(!registerBody.includes('$2'));

    const login = await fetch(apiUrl + '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ email: ownerEmail, password }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const loginJson = await login.json();
    assert.equal(loginJson.user.password, undefined);
    assert.equal(loginJson.token, undefined);
    assert.ok(!JSON.stringify(loginJson).includes('$2a$'));
    assert.ok(!JSON.stringify(loginJson).includes('$2b$'));

    const status = await fetch(apiUrl + '/auth/status', { headers: { Cookie: cookie } });
    assert.equal(status.status, 200);
    const statusJson = await status.json();
    assert.equal(statusJson.authenticated, true);
    assert.equal(statusJson.user.email, ownerEmail);
    assert.equal(statusJson.user.password, undefined);
    assert.ok(statusJson.csrfToken);
});

test('dotfile routes and malformed requests return sanitized errors without stack traces', async () => {
    for (const sensitivePath of ['/.env', '/.env.example', '/.git/HEAD', '/.git/config']) {
        const res = await fetch(baseUrl + sensitivePath, { headers: { Accept: 'text/html' } });
        assert.equal(res.status, 404);
        const text = await res.text();
        assert.ok(!text.includes('JWT_SECRET'));
        assert.ok(!text.includes('DB_PASSWORD'));
        assert.ok(!text.includes('ref: refs/'));
    }

    const malformed = await fetch(apiUrl + '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: '{bad json',
    });
    assert.equal(malformed.status, 400);
    const body = await malformed.json();
    assert.equal(body.code, 'INVALID_REQUEST');
    assert.ok(body.requestId);
    assert.equal(body.stack, undefined);
    assert.ok(!JSON.stringify(body).includes('SyntaxError'));
    assert.ok(!JSON.stringify(body).includes(projectRoot));

    const notFound = await fetch(apiUrl + '/does-not-exist');
    assert.equal(notFound.status, 404);
    const notFoundJson = await notFound.json();
    assert.equal(notFoundJson.code, 'NOT_FOUND');
    assert.ok(notFoundJson.requestId);
});

test('security headers and SQL-injection-like catalogue queries behave safely', async () => {
    const res = await fetch(apiUrl + '/properties?q=' + encodeURIComponent("' OR 1=1 --"));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    assert.ok(res.headers.get('x-request-id'));

    const nulLogin = await fetch(apiUrl + '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ email: 'bad\0@rentnest.example', password: 'LongEnoughPassword123' }),
    });
    assert.equal(nulLogin.status, 400);

    assert.equal((await fetch(apiUrl + '/properties?page=10001')).status, 400);
    assert.equal((await fetch(apiUrl + '/properties?bedrooms=31')).status, 400);
    assert.equal((await fetch(apiUrl + '/properties?min_rent=0')).status, 400);
});

test('production frontend bundle contains no source maps or sensitive configuration values', () => {
    const distDir = path.join(projectRoot, 'frontend', 'dist');
    const files = walkFiles(distDir);
    assert.ok(files.some(file => file.endsWith('.js')), 'Expected built JS bundle in frontend/dist');
    assert.equal(files.some(file => file.endsWith('.map')), false, 'Production build must not emit source maps');

    const sensitiveValues = [
        process.env.JWT_SECRET,
        process.env.DB_PASSWORD,
        process.env.MYSQL_ROOT_PASSWORD,
        process.env.DEMO_PASSWORD,
        process.env.CONTACT_RECIPIENT_EMAIL,
        process.env.SMTP_PASSWORD,
        process.env.BREVO_API_KEY,
        process.env.TURNSTILE_SECRET_KEY,
    ].filter(value => value && value.length >= 6);

    for (const file of files) {
        if (!/\.(js|css|html|svg)$/i.test(file)) continue;
        const content = readFileSync(file, 'utf8');
        for (const secret of sensitiveValues) {
            assert.ok(!content.includes(secret), `Sensitive value found in built file ${path.basename(file)}`);
        }
    }
});
