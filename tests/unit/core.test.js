const assert = require('node:assert/strict');
const { test } = require('node:test');

const { positiveId, pageNumber, pageResult, pageOffset, perPage } = require('../../backend/src/utils/pagination');
const validateContact = require('../../backend/src/validators/contactValidation');
const { escapeHtml, stripHeaderControls, classifyMailError } = require('../../backend/src/services/mailService');
const { keyPattern } = require('../../backend/src/services/imageStorage');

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
