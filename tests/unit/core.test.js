const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');

const { positiveId, pageNumber, pageResult, pageOffset, perPage, boundedInt, limitOffset } = require('../../backend/src/utils/pagination');
const validateContact = require('../../backend/src/validators/contactValidation');
const { escapeHtml, stripHeaderControls, classifyMailError } = require('../../backend/src/services/mailService');
const { keyPattern, createS3Storage } = require('../../backend/src/services/imageStorage');

test('pagination helpers enforce positive integer and upper page bounds', () => {
    assert.equal(perPage, 12);
    assert.equal(positiveId('1'), 1);
    assert.equal(positiveId('4294967295'), 4294967295);
    for (const bad of ['0', '-1', '4294967296', '1a', '1.5', '', null, undefined, ['1']]) {
        assert.equal(positiveId(bad), null);
    }
    assert.equal(pageNumber(undefined), 1);
    assert.equal(pageNumber('10000'), 10000);
    assert.equal(pageNumber('10001'), null);
    assert.equal(pageNumber('0'), null);
    assert.equal(pageOffset(1), 0);
    assert.equal(pageOffset(3), 24);
    assert.deepEqual(pageResult(['a'], 13, 2), { data: ['a'], total: 13, page: 2, perPage: 12 });
    assert.equal(boundedInt(1, 1, 25), 1);
    assert.equal(boundedInt(25, 1, 25), 25);
    assert.equal(limitOffset(12, 0), 'LIMIT 12 OFFSET 0');
    assert.equal(limitOffset(1000, 120000), 'LIMIT 1000 OFFSET 120000');
    for (const bad of [0, -1, 1.5, 26, '1', '1; DROP TABLE users', NaN, Infinity, null, undefined, [1], true]) {
        assert.throws(() => boundedInt(bad, 1, 25), RangeError);
    }
    assert.throws(() => limitOffset(12, -1), RangeError);
    assert.throws(() => limitOffset(12, 120001), RangeError);
});

test('DB_CONNECT_TIMEOUT_MS validates bounded serverless connection timeouts', () => {
    const projectRoot = path.resolve(__dirname, '../..');
    const loadEnv = overrides => spawnSync(process.execPath, [
        '-e',
        "const { database } = require('./backend/src/config/env'); console.log(database.connectTimeout);",
    ], {
        cwd: projectRoot,
        encoding: 'utf8',
        env: {
            ...process.env,
            NODE_ENV: 'test',
            APP_ORIGIN: 'http://127.0.0.1:5174',
            JWT_SECRET: 'unit-test-secret-with-at-least-32-bytes',
            DB_HOST: '127.0.0.1',
            DB_USER: 'rentnest_app',
            DB_PASSWORD: 'test-password',
            DB_NAME: 'rentnest_test',
            DB_TLS: 'false',
            ...overrides,
        },
    });

    const def = loadEnv({ DB_CONNECT_TIMEOUT_MS: '' });
    assert.equal(def.status, 0);
    assert.equal(def.stdout.trim(), '15000');

    for (const valid of ['1000', '30000']) {
        const res = loadEnv({ DB_CONNECT_TIMEOUT_MS: valid });
        assert.equal(res.status, 0);
        assert.equal(res.stdout.trim(), valid);
    }

    for (const invalid of ['999', '30001', 'abc', '1.5', '-100']) {
        const res = loadEnv({ DB_CONNECT_TIMEOUT_MS: invalid });
        assert.notEqual(res.status, 0);
        assert.match(res.stderr, /DB_CONNECT_TIMEOUT_MS must be an integer between 1000 and 30000/);
    }
});

test('contact validator enforces exact field boundaries and control-character protection', () => {
    const validMin = validateContact({
        name: 'AB',
        email: 'a@b.co',
        subject: 'Sub',
        category: 'other',
        message: '1234567890',
    });
    assert.deepEqual(validMin.errors, {});

    const validMax = validateContact({
        name: 'N'.repeat(100),
        email: 'user@example.com',
        subject: 'S'.repeat(140),
        category: 'feedback',
        message: 'M'.repeat(4000),
    });
    assert.deepEqual(validMax.errors, {});

    const invalidBounds = validateContact({
        name: 'A',
        email: 'bad-email',
        subject: 'Hi',
        category: 'unknown',
        message: '123456789',
    });
    assert.deepEqual(Object.keys(invalidBounds.errors).sort(), ['category', 'email', 'message', 'name', 'subject']);

    const tooLong = validateContact({
        name: 'N'.repeat(101),
        email: 'a'.repeat(65) + '@example.com',
        subject: 'S'.repeat(141),
        category: 'account',
        message: 'M'.repeat(4001),
    });
    assert.deepEqual(Object.keys(tooLong.errors).sort(), ['email', 'message', 'name', 'subject']);

    const controlAttempt = validateContact({
        name: 'Name\r\nBcc: x@y.z',
        email: 'user\0@example.com',
        subject: 'Subj\nHeader: x',
        category: 'other',
        message: 'Hello\x07world message',
    });
    assert.deepEqual(Object.keys(controlAttempt.errors).sort(), ['email', 'message', 'name', 'subject']);

    const normalized = validateContact({
        name: 'Normal User',
        email: 'user@example.com',
        subject: 'Line endings',
        category: 'listing',
        message: 'First line\r\nSecond line',
    });
    assert.deepEqual(normalized.errors, {});
    assert.equal(normalized.values[4], 'First line\nSecond line');
});

test('mail and storage helpers sanitize headers, classify errors, and validate UUIDv4 keys', () => {
    assert.equal(escapeHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;');
    assert.equal(stripHeaderControls('Alice\r\nBcc:\x00Bob'), 'Alice Bcc: Bob');
    assert.equal(classifyMailError({ code: 'EAUTH' }), 'SMTP_AUTH_FAILED');
    assert.equal(classifyMailError({ responseCode: 550 }), 'SMTP_REJECTED');
    assert.equal(classifyMailError({ responseCode: 421 }), 'SMTP_TRANSIENT');
    assert.equal(classifyMailError({ command: 'DATA', code: 'ETIMEDOUT' }), 'SMTP_DELIVERY_AMBIGUOUS');
    assert.equal(classifyMailError({ code: 'ETIMEDOUT' }), 'SMTP_TIMEOUT');
    assert.equal(classifyMailError({ code: 'ECONNREFUSED' }), 'SMTP_CONNECTION_ERROR');
    assert.equal(classifyMailError({ code: 'HTTPS_REJECTED' }), 'HTTPS_REJECTED');

    assert.equal(keyPattern.test('11111111-1111-4111-8111-111111111111.webp'), true);
    assert.equal(keyPattern.test('../11111111-1111-4111-8111-111111111111.webp'), false);
    assert.equal(keyPattern.test('11111111-1111-4111-8111-111111111111.jpg'), false);
});

test('S3 storage preserves base-path and root-path endpoints with signed GET, PUT, and DELETE', async () => {
    const key = '11111111-1111-4111-8111-111111111111.webp';
    const payload = Buffer.from('RIFF\x00\x00\x00\x00WEBP');
    const calls = [];
    const mockFetch = async (url, init) => {
        calls.push({ url, method: init.method, headers: new Headers(init.headers), redirect: init.redirect });
        if (init.method === 'GET') {
            return new Response(payload, { status: 200 });
        }
        return new Response(null, { status: 200 });
    };

    const baseConfig = {
        bucket: 'rentnest-private',
        accessKeyId: 'test-access-key',
        secretAccessKey: 'test-secret-key',
        region: 'ap-south-1',
        fetchImpl: mockFetch,
    };

    const supabase = createS3Storage({
        ...baseConfig,
        endpointValue: 'https://demo-project.storage.supabase.co/storage/v1/s3/',
    });
    await supabase.put(key, payload);
    const fetched = await supabase.read(key, payload.length);
    await supabase.remove(key);

    assert.deepEqual(fetched, payload);
    assert.equal(calls.length, 3);
    assert.deepEqual(
        calls.map(c => [c.method, c.url]),
        [
            ['PUT', `https://demo-project.storage.supabase.co/storage/v1/s3/rentnest-private/rentnest/${key}`],
            ['GET', `https://demo-project.storage.supabase.co/storage/v1/s3/rentnest-private/rentnest/${key}`],
            ['DELETE', `https://demo-project.storage.supabase.co/storage/v1/s3/rentnest-private/rentnest/${key}`],
        ]
    );
    assert.equal(calls[0].headers.get('content-type'), 'image/webp');
    for (const call of calls) {
        assert.equal(call.redirect, 'error');
        assert.match(call.headers.get('authorization') || '', /^AWS4-HMAC-SHA256 Credential=test-access-key\/\d{8}\/ap-south-1\/s3\/aws4_request/);
    }

    calls.length = 0;
    const rootEndpoint = createS3Storage({
        ...baseConfig,
        endpointValue: 'https://s3.example.test',
    });
    await rootEndpoint.put(key, payload);
    await rootEndpoint.read(key, payload.length);
    await rootEndpoint.remove(key);
    assert.deepEqual(
        calls.map(c => [c.method, c.url]),
        [
            ['PUT', `https://s3.example.test/rentnest-private/rentnest/${key}`],
            ['GET', `https://s3.example.test/rentnest-private/rentnest/${key}`],
            ['DELETE', `https://s3.example.test/rentnest-private/rentnest/${key}`],
        ]
    );

    for (const badEndpoint of [
        'http://s3.example.test/storage/v1/s3',
        'https://user:pass@s3.example.test/storage/v1/s3',
        'https://s3.example.test/storage/v1/s3?query=1',
        'https://s3.example.test/storage/v1/s3#hash',
        'https://s3.example.test/storage/../s3',
        'https://s3.example.test/storage//s3',
    ]) {
        assert.throws(() => createS3Storage({ ...baseConfig, endpointValue: badEndpoint }), /Configure the private S3-compatible image bucket/);
    }
});
