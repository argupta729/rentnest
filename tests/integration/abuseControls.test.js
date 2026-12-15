const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
require('dotenv').config({ quiet: true });

process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('Abuse tests require rentnest_test');
process.env.TOTAL_STORAGE_LIMIT_MB = '1';
const app = require('../../backend/src/app');
const pool = require('../../backend/src/config/db');
const { origin } = require('../../backend/src/config/env');
const migrate = require('../../scripts/migrate');
const { reserve, QuotaExceeded } = require('../../backend/src/services/quotas');
const { reserveImageObject } = require('../../backend/src/services/imageBudget');
const { verifyChallenge } = require('../../backend/src/services/challenge');
const { processDueOutbox, claimDueOutbox } = require('../../backend/src/services/contactOutbox');
const { setMailTransport, resetMailTransport, httpsTransport } = require('../../backend/src/services/mailService');
const run = randomUUID();
let server;
let base;
const senders = [];
const objects = [];
const accounts = [run + '@rentnest.example'];

async function post(path, ip, body, extraHeaders = {}) {
    return fetch(base + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json',
        'X-Forwarded-For': ip, ...extraHeaders }, body: JSON.stringify(body) });
}

async function contact() {
    const email = randomUUID() + '@rentnest.example';
    const key = randomUUID();
    senders.push(email);
    const response = await post('/contact', '192.0.2.15', {
        name: 'Synthetic visitor', email, category: 'other', subject: 'Audit fixture', message: 'Synthetic support message.',
    }, { 'Idempotency-Key': key });
    assert.equal(response.status, 201);
    const data = await response.json();
    assert.deepEqual(data, { received: true });
    const [[row]] = await pool.execute('SELECT id FROM contact_submissions WHERE request_key = ?', [key]);
    return row.id;
}

before(async () => {
    await migrate();
    await pool.query("DELETE FROM resource_quotas WHERE resource IN ('registration', 'upload_bytes', 'email', 'property', 'inquiry', 'contact')");
    app.set('trust proxy', 'loopback');
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api';
});

after(async () => {
    resetMailTransport();
    if (server) await new Promise(resolve => server.close(resolve));
    try {
        if (senders.length) await pool.query('DELETE FROM contact_submissions WHERE email IN (?)', [senders]);
        if (objects.length) {
            await pool.query('DELETE FROM property_image_cleanup WHERE storage_key IN (?)', [objects]);
            await pool.query('DELETE FROM managed_image_objects WHERE storage_key IN (?)', [objects]);
        }
        await pool.query("DELETE FROM resource_quotas WHERE resource IN ('registration', 'upload_bytes', 'email', 'property', 'inquiry', 'contact')");
        await pool.query('DELETE p FROM properties p JOIN users u ON p.owner_id = u.id WHERE u.email IN (?)', [accounts]);
        await pool.query('DELETE FROM users WHERE email IN (?)', [accounts]);
    } finally { await pool.end(); }
});

test('app-wide reservation is atomic and persists in a new Node process', async () => {
    await pool.execute("DELETE FROM resource_quotas WHERE resource = 'upload_bytes'");
    process.env.DAILY_IMAGE_INPUT_LIMIT_MB = '1';
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => reserve({ upload_bytes: 256 * 1024 })));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 4);
    assert.equal(results.filter(result => result.reason instanceof QuotaExceeded && result.reason.seconds > 0).length, 4);
    execFileSync(process.execPath, ['-e', `
        const { reserve, QuotaExceeded } = require('./backend/src/services/quotas');
        const pool = require('./backend/src/config/db');
        reserve({ upload_bytes: 1 }).then(() => { process.exitCode = 1; }, error => {
            if (!(error instanceof QuotaExceeded)) process.exitCode = 1;
        }).finally(() => pool.end());
    `], { stdio: 'ignore' });
    await pool.execute("UPDATE resource_quotas SET utc_day = UTC_DATE() - INTERVAL 1 DAY WHERE resource = 'upload_bytes'");
    await reserve({ upload_bytes: 1 });
    const [[row]] = await pool.execute("SELECT used FROM resource_quotas WHERE resource = 'upload_bytes'");
    assert.equal(Number(row.used), 1);
    delete process.env.DAILY_IMAGE_INPUT_LIMIT_MB;
});

test('default IP limits reject repeat registration, contact and login attempts', async () => {
    for (const [path, count, ip] of [['/auth/register', 3, '192.0.2.10'], ['/contact', 3, '192.0.2.11'], ['/auth/login', 5, '192.0.2.12']]) {
        for (let i = 0; i < count; i++) assert.equal((await post(path, ip, {})).status, 400);
        const denied = await post(path, ip, {});
        assert.equal(denied.status, 429);
        assert.ok(Number(denied.headers.get('retry-after')) > 0);
    }
});

test('distributed registrations share one persistent budget', async () => {
    await pool.execute("DELETE FROM resource_quotas WHERE resource = 'registration'");
    process.env.DAILY_REGISTRATION_LIMIT = '1';
    const payload = { name: 'Synthetic quota user', email: run + '@rentnest.example', password: randomUUID(), role: 'tenant' };
    assert.equal((await post('/auth/register', '192.0.2.21', payload)).status, 201);
    for (const host of [22, 23, 24]) {
        const response = await post('/auth/register', `192.0.2.${host}`, { ...payload, email: randomUUID() + '@rentnest.example' });
        assert.equal(response.status, 429);
        assert.equal((await response.json()).code, 'QUOTA_EXCEEDED');
    }
    delete process.env.DAILY_REGISTRATION_LIMIT;
});

test('concurrent listing and inquiry writes cannot exceed account limits', async () => {
    await pool.query("DELETE FROM resource_quotas WHERE resource IN ('property', 'inquiry')");
    async function auth(role, host) {
        const email = randomUUID() + '@rentnest.example';
        const ip = `192.0.2.${host}`;
        accounts.push(email);
        const password = randomUUID();
        assert.equal((await post('/auth/register', ip, { name: 'Quota fixture', email, password, role })).status, 201);
        const signedIn = await post('/auth/login', ip, { email, password });
        assert.equal(signedIn.status, 200);
        const authorization = { Cookie: signedIn.headers.get('set-cookie').split(';')[0],
            'X-CSRF-Token': (await signedIn.json()).csrfToken };
        return { ip, authorization };
    }
    const owner = await auth('owner', 25);
    const tenant = await auth('tenant', 26);
    const listing = { title: 'Synthetic listing', description: 'Test home', rent: 5000, city: 'Pune',
        location: 'Central', property_type: 'Apartment', bedrooms: 1, area_sqft: 300, published: true };
    const writes = await Promise.all(Array.from({ length: 11 }, () => post('/properties', owner.ip, listing, owner.authorization)));
    assert.equal(writes.filter(response => response.status === 201).length, 10);
    assert.equal(writes.filter(response => response.status === 429).length, 1);
    const ids = await Promise.all(writes.filter(response => response.status === 201).map(async response => (await response.json()).id));
    const other = await auth('owner', 27);
    const extra = await post('/properties', other.ip, listing, other.authorization);
    assert.equal(extra.status, 201);
    ids.push((await extra.json()).id);
    const inquiries = await Promise.all(ids.map(id => post(`/inquiries/property/${id}`, tenant.ip,
        { message: 'Synthetic inquiry about this listing.' }, tenant.authorization)));
    assert.equal(inquiries.filter(response => response.status === 201).length, 10);
    assert.equal(inquiries.filter(response => response.status === 429).length, 1);
});

test('pending and live managed photos reserve the same storage budget across workers', async () => {
    const keys = Array.from({ length: 4 }, () => randomUUID() + '.webp');
    objects.push(...keys);
    const [[{ used }]] = await pool.execute('SELECT COALESCE(SUM(bytes), 0) AS used FROM managed_image_objects');
    const bytes = Math.floor((1024 * 1024 - Number(used)) / 2);
    assert.ok(bytes > 1);
    const results = await Promise.allSettled(keys.map(key => reserveImageObject(key, bytes)));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 2);
    assert.equal(results.filter(result => result.reason instanceof QuotaExceeded).length, 2);
    const [rows] = await pool.query('SELECT storage_key FROM property_image_cleanup WHERE storage_key IN (?)', [keys]);
    assert.equal(rows.length, 2);
});

test('Turnstile accepts the expected action and hostname once and fails closed', async () => {
    const config = { enabled: true, secret: 'synthetic-test-secret', hostname: 'rentnest.example' };
    const used = new Set();
    const verifier = async (url, { body, signal }) => {
        assert.equal(new URL(url).hostname, 'challenges.cloudflare.com');
        assert.equal(body.get('secret'), config.secret);
        assert.ok(signal instanceof AbortSignal);
        const token = body.get('response');
        const success = !used.has(token) && token !== 'expired';
        used.add(token);
        return Response.json({ success, action: token === 'wrong-action' ? 'contact' : 'register',
            hostname: token === 'wrong-origin' ? 'other.example' : config.hostname });
    };
    assert.equal(await verifyChallenge('test-token', 'register', config, verifier), true);
    for (const token of ['test-token', 'expired', 'wrong-action', 'wrong-origin', '']) {
        assert.equal(await verifyChallenge(token, 'register', config, verifier), false);
    }
    await assert.rejects(verifyChallenge('offline', 'register', config, async () => { throw new Error('offline'); }));
});

test('daily outbound quota counts a retry and blocks attempts across workers', async () => {
    await pool.execute("DELETE FROM resource_quotas WHERE resource = 'email'");
    Object.assign(process.env, { DAILY_EMAIL_LIMIT: '2', MAIL_ENABLED: 'true', MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'smtp.rentnest.example', MAIL_FROM: 'sender@rentnest.example', CONTACT_RECIPIENT_EMAIL: 'support@rentnest.example' });
    const first = await contact();
    const second = await contact();
    let calls = 0;
    setMailTransport({ async sendMail() {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error('mock connection timeout'), { code: 'ETIMEDOUT', command: 'CONN' });
        return {};
    } });
    assert.equal((await processDueOutbox({ submissionId: first })).retried, 1);
    await pool.execute('UPDATE contact_email_outbox SET next_attempt_at = NOW() WHERE submission_id = ?', [first]);
    assert.equal((await processDueOutbox({ submissionId: first })).sent, 1);
    const [one, two] = await Promise.all([processDueOutbox({ submissionId: second }), processDueOutbox({ submissionId: second })]);
    assert.equal(one.skipped + two.skipped, 1);
    assert.equal(calls, 2);
    const [[row]] = await pool.execute('SELECT attempt_count, last_error_code FROM contact_email_outbox WHERE submission_id = ?', [second]);
    assert.equal(row.attempt_count, 0);
    assert.equal(row.last_error_code, 'DAILY_EMAIL_LIMIT');
    delete process.env.DAILY_EMAIL_LIMIT;
});

test('stale in-flight delivery stops, while a stale reservation can be reclaimed', async () => {
    const id = await contact();
    assert.equal((await claimDueOutbox({ submissionId: id })).length, 1);
    await pool.execute('UPDATE contact_email_outbox SET locked_at = NOW() - INTERVAL 6 MINUTE WHERE submission_id = ?', [id]);
    assert.equal((await claimDueOutbox({ submissionId: id })).length, 1);
    await pool.execute("UPDATE contact_email_outbox SET locked_at = NOW() - INTERVAL 6 MINUTE, last_error_code = 'DELIVERY_STARTED', attempt_count = 1 WHERE submission_id = ?", [id]);
    assert.equal((await processDueOutbox({ submissionId: id })).processed, 0);
    const [[row]] = await pool.execute('SELECT status, last_error_code FROM contact_email_outbox WHERE submission_id = ?', [id]);
    assert.deepEqual(row, { status: 'failed', last_error_code: 'DELIVERY_AMBIGUOUS' });
    process.env.MAIL_ENABLED = 'false';
    assert.equal((await processDueOutbox()).mailEnabled, false);
});

test('HTTPS accepts a configured mailbox and sanitized payload without contacting Brevo', async () => {
    const message = { from: 'Support <noreply@rentnest.example>', to: 'operator@rentnest.example',
        replyTo: { address: 'visitor@rentnest.example', name: 'Visitor' }, subject: 'Synthetic', text: 'Example', html: '<p>Example</p>' };
    const transport = httpsTransport('fake-key', async (url, options) => {
        assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers['api-key'], 'fake-key');
        const payload = JSON.parse(options.body);
        assert.deepEqual(payload.to, [{ email: 'operator@rentnest.example' }]);
        assert.deepEqual(payload.replyTo, { email: 'visitor@rentnest.example', name: 'Visitor' });
        assert.equal(payload.htmlContent, '<p>Example</p>');
        return Response.json({}, { status: 201 });
    });
    await transport.sendMail(message);
    await assert.rejects(httpsTransport('fake-key', async () => new Response(null, { status: 429 })).sendMail(message), { code: 'HTTPS_TRANSIENT' });
    await assert.rejects(httpsTransport('fake-key', async () => { throw new Error('timeout'); }).sendMail(message), { code: 'DELIVERY_AMBIGUOUS' });
});

test('production flags fail closed and protected keys are never public', async () => {
    const response = await fetch(base + '/public-config');
    assert.deepEqual(Object.keys(await response.json()).sort(), ['contactEnabled', 'registrationEnabled', 'turnstileSiteKey']);
    const productionEnv = { ...process.env, NODE_ENV: 'production', APP_ORIGIN: 'https://rentnest.example',
        DB_HOST: 'localhost', DB_TLS: 'true',
        REGISTRATION_ENABLED: 'true', TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '' };
    assert.throws(() => execFileSync(process.execPath, ['-e', "require('./backend/src/config/abuseConfig')"],
        { env: productionEnv, stdio: ['ignore', 'ignore', 'pipe'] }),
    error => /Enabled public forms in production require both Turnstile keys/.test(error.stderr?.toString()));
    execFileSync(process.execPath, ['-e', `
        const assert = require('node:assert/strict');
        const app = require('./backend/src/app');
        const server = app.listen(0, '127.0.0.1', async () => {
            const base = 'http://127.0.0.1:' + server.address().port;
            const headers = { Origin: process.env.APP_ORIGIN, 'Content-Type': 'application/json' };
            try {
                assert.equal((await fetch(base + '/api/health')).status, 200);
                assert.equal((await fetch(base + '/api/contact', { method: 'POST', headers })).status, 503);
                assert.equal((await fetch(base + '/api/auth/register', { method: 'POST', headers })).status, 503);
                assert.equal((await fetch(base + '/api/properties', { method: 'POST', headers })).status, 503);
                const config = await (await fetch(base + '/api/public-config')).json();
                assert.equal(config.contactEnabled, false);
                assert.equal(config.registrationEnabled, false);
            } catch { process.exitCode = 1; } finally { server.close(); }
        });
    `], { env: { ...productionEnv, REGISTRATION_ENABLED: 'false', CONTACT_ENABLED: 'false', MAINTENANCE_MODE: 'true', MAIL_ENABLED: 'false', IMAGE_STORAGE_DRIVER: 'disabled' }, stdio: 'ignore' });
});
