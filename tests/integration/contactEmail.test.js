const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
require('dotenv').config({ quiet: true });

process.env.NODE_ENV = 'test';
process.env.CONTACT_LIMIT_PER_IP = '20';
process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('Email tests require the RentNest test database');

const app = require('../../backend/src/app');
const pool = require('../../backend/src/config/db');
const migrate = require('../../scripts/migrate');
const { origin } = require('../../backend/src/config/env');
const {
    setMailTransport,
    resetMailTransport,
    buildContactNotificationEmail,
    escapeHtml,
    classifyMailError,
} = require('../../backend/src/services/mailService');
const {
    claimDueOutbox,
    processDueOutbox,
    computeBackoffSeconds,
} = require('../../backend/src/services/contactOutbox');

const run = randomUUID();
const testRecipient = 'support-sink.' + run + '@rentnest.example';
const testFrom = 'RentNest Support <noreply.' + run + '@rentnest.example>';
const createdEmails = [];
let server;
let url;

const envBackup = {};
function setMailEnv(overrides) {
    for (const [key, value] of Object.entries(overrides)) {
        if (!(key in envBackup)) envBackup[key] = process.env[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

function restoreMailEnv() {
    for (const [key, value] of Object.entries(envBackup)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

async function submissionIdByKey(requestKey) {
    const [[row]] = await pool.execute('SELECT id FROM contact_submissions WHERE request_key = ?', [requestKey.toLowerCase()]);
    assert.ok(row?.id);
    return row.id;
}

async function postContact(body, idempotencyKey = randomUUID()) {
    const response = await fetch(url + '/contact', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: origin,
            'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(body),
    });
    const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null;
    return { status: response.status, data, idempotencyKey };
}

before(async () => {
    await migrate();
    await pool.query("DELETE FROM resource_quotas WHERE resource IN ('contact', 'email')");
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + server.address().port + '/api';
});

after(async () => {
    resetMailTransport();
    restoreMailEnv();
    if (server) await new Promise(resolve => server.close(resolve));
    try {
        if (createdEmails.length) {
            await pool.query('DELETE FROM contact_submissions WHERE email IN (?)', [createdEmails]);
        }
        await pool.query("DELETE FROM resource_quotas WHERE resource IN ('contact', 'email')");
    } finally {
        await pool.end();
    }
});

test('contact submission queues and dispatches email with correct recipient, Reply-To, and HTML escaping', async () => {
    const sentMessages = [];
    setMailTransport({
        async sendMail(message) {
            sentMessages.push(message);
            return { messageId: '<msg-' + run + '@rentnest.example>' };
        },
    });
    setMailEnv({
        MAIL_ENABLED: 'true',
        CONTACT_RECIPIENT_EMAIL: testRecipient,
        MAIL_FROM: testFrom,
        SMTP_HOST: 'smtp.rentnest.example',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_USER: 'smtp-secret-user',
        SMTP_PASSWORD: 'smtp-secret-password',
    });

    const senderEmail = 'visitor.' + run + '@rentnest.example';
    createdEmails.push(senderEmail);
    const payload = {
        name: 'Alex <Visitor>',
        email: senderEmail,
        subject: 'Question about <script>alert(1)</script> listing',
        category: 'listing',
        message: 'Hello team,\nPlease check <img src=x onerror=alert(1)> & "details".',
    };
    const key = randomUUID();
    const res = await postContact(payload, key);
    assert.equal(res.status, 201);
    assert.deepEqual(res.data, { received: true });
    assert.equal(res.data.id, undefined);
    const submissionId = await submissionIdByKey(key);
    assert.equal(sentMessages.length, 0, 'HTTP submission must not dispatch mail');
    assert.equal((await processDueOutbox({ submissionId })).sent, 1);
    const rawJson = JSON.stringify(res.data);
    assert.ok(!rawJson.includes(testRecipient));
    assert.ok(!rawJson.includes('smtp-secret-user'));
    assert.ok(!rawJson.includes('smtp-secret-password'));
    assert.ok(!rawJson.includes('smtp.rentnest.example'));

    assert.equal(sentMessages.length, 1);
    const mail = sentMessages[0];
    assert.equal(mail.to, testRecipient);
    assert.equal(mail.from, testFrom);
    assert.deepEqual(mail.replyTo, { name: 'Alex <Visitor>', address: senderEmail });
    assert.ok(mail.subject.includes('#' + submissionId));
    assert.ok(mail.text.includes(senderEmail));
    assert.ok(mail.text.includes('Listing'));
    assert.ok(!mail.html.includes('<script>'));
    assert.ok(mail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(mail.html.includes('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;details&quot;'));

    const [[outbox]] = await pool.execute(
        'SELECT status, attempt_count, sent_at, last_error_code FROM contact_email_outbox WHERE submission_id = ?',
        [submissionId]
    );
    assert.equal(outbox.status, 'sent');
    assert.equal(outbox.attempt_count, 1);
    assert.ok(outbox.sent_at);
    assert.equal(outbox.last_error_code, null);

    // Identical retry must not duplicate submission or email
    const retry = await postContact(payload, key);
    assert.equal(retry.status, 200);
    assert.deepEqual(retry.data, { received: true });
    assert.equal((await processDueOutbox({ submissionId })).processed, 0);
    assert.equal(sentMessages.length, 1);
});

test('disabled email configuration stores submission without sending and leaves outbox pending', async () => {
    let called = 0;
    setMailTransport({
        async sendMail() {
            called += 1;
            return { messageId: 'unexpected' };
        },
    });
    setMailEnv({
        MAIL_ENABLED: 'false',
        CONTACT_RECIPIENT_EMAIL: testRecipient,
        MAIL_FROM: testFrom,
        SMTP_HOST: '',
        SMTP_USER: '',
        SMTP_PASSWORD: '',
    });

    const senderEmail = 'disabled.' + run + '@rentnest.example';
    createdEmails.push(senderEmail);
    const res = await postContact({
        name: 'Disabled Mode Tester',
        email: senderEmail,
        subject: 'Disabled mail check',
        category: 'feedback',
        message: 'Testing that disabled mail still stores the message cleanly.',
    });
    assert.equal(res.status, 201);
    assert.deepEqual(res.data, { received: true });
    const submissionId = await submissionIdByKey(res.idempotencyKey);
    assert.equal(called, 0);

    const workerResult = await processDueOutbox();
    assert.equal(workerResult.mailEnabled, false);
    assert.equal(called, 0);

    const [[outbox]] = await pool.execute(
        'SELECT status, attempt_count FROM contact_email_outbox WHERE submission_id = ?',
        [submissionId]
    );
    assert.equal(outbox.status, 'pending');
    assert.equal(outbox.attempt_count, 0);
});

test('SMTP failures schedule exponential backoff retries, recover on retry, and mark failed when exhausted', async () => {
    let fail = true;
    setMailTransport({
        async sendMail() {
            if (fail) {
                const err = new Error('Temporary SMTP failure with secret-host');
                err.code = 'ETIMEDOUT';
                throw err;
            }
            return { messageId: '<recovered-' + run + '@rentnest.example>' };
        },
    });
    setMailEnv({
        MAIL_ENABLED: 'true',
        CONTACT_RECIPIENT_EMAIL: testRecipient,
        MAIL_FROM: testFrom,
        SMTP_HOST: 'smtp.rentnest.example',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_USER: '',
        SMTP_PASSWORD: '',
    });

    const senderEmail = 'retry.' + run + '@rentnest.example';
    createdEmails.push(senderEmail);
    const res = await postContact({
        name: 'Retry Tester',
        email: senderEmail,
        subject: 'SMTP transient failure test',
        category: 'account',
        message: 'This submission encounters an initial SMTP timeout and should recover.',
    });
    assert.equal(res.status, 201);
    assert.deepEqual(res.data, { received: true });
    const submissionId = await submissionIdByKey(res.idempotencyKey);
    assert.ok(!JSON.stringify(res.data).includes('ETIMEDOUT'));
    assert.ok(!JSON.stringify(res.data).includes('secret-host'));

    assert.equal((await processDueOutbox({ submissionId })).retried, 1);
    const [[afterFirstFail]] = await pool.execute(
        'SELECT status, attempt_count, next_attempt_at, last_error_code FROM contact_email_outbox WHERE submission_id = ?',
        [submissionId]
    );
    assert.equal(afterFirstFail.status, 'pending');
    assert.equal(afterFirstFail.attempt_count, 1);
    assert.ok(afterFirstFail.next_attempt_at);
    assert.equal(afterFirstFail.last_error_code, 'SMTP_TIMEOUT');

    assert.equal(computeBackoffSeconds(1, 30), 30);
    assert.equal(computeBackoffSeconds(2, 30), 60);
    assert.equal(computeBackoffSeconds(3, 30), 120);

    // Make due immediately and recover on retry
    await pool.execute(
        'UPDATE contact_email_outbox SET next_attempt_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE submission_id = ?',
        [submissionId]
    );
    fail = false;
    const summary = await processDueOutbox({ submissionId });
    assert.ok(summary.sent >= 1);

    const [[recovered]] = await pool.execute(
        'SELECT status, attempt_count, sent_at, last_error_code FROM contact_email_outbox WHERE submission_id = ?',
        [submissionId]
    );
    assert.equal(recovered.status, 'sent');
    assert.equal(recovered.attempt_count, 2);
    assert.ok(recovered.sent_at);
    assert.equal(recovered.last_error_code, null);

    // Test exhaustion after max_attempts
    fail = true;
    const exhaustedEmail = 'exhaust.' + run + '@rentnest.example';
    createdEmails.push(exhaustedEmail);
    const ex = await postContact({
        name: 'Exhaustion Tester',
        email: exhaustedEmail,
        subject: 'Exhaust retry test',
        category: 'other',
        message: 'Testing bounded retry exhaustion after max attempts.',
    });
    assert.equal(ex.status, 201);
    const exId = await submissionIdByKey(ex.idempotencyKey);
    await pool.execute(
        'UPDATE contact_email_outbox SET attempt_count = max_attempts - 1, next_attempt_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE submission_id = ?',
        [exId]
    );
    const exhaustedRun = await processDueOutbox({ submissionId: exId });
    assert.ok(exhaustedRun.failed >= 1);
    const [[failedRow]] = await pool.execute(
        'SELECT status, attempt_count, next_attempt_at, last_error_code FROM contact_email_outbox WHERE submission_id = ?',
        [exId]
    );
    assert.equal(failedRow.status, 'failed');
    assert.equal(failedRow.attempt_count, 5);
    assert.equal(failedRow.next_attempt_at, null);
    assert.equal(failedRow.last_error_code, 'SMTP_TIMEOUT');
});

test('concurrent workers cannot claim the same outbox item and legacy rows are not emailed retroactively', async () => {
    setMailEnv({ MAIL_ENABLED: 'false' });
    const concurrentEmail = 'concurrent.' + run + '@rentnest.example';
    const legacyEmail = 'legacy.' + run + '@rentnest.example';
    createdEmails.push(concurrentEmail, legacyEmail);

    const res = await postContact({
        name: 'Concurrency Tester',
        email: concurrentEmail,
        subject: 'Concurrent claim test',
        category: 'inquiry',
        message: 'Testing SKIP LOCKED concurrent worker claiming.',
    });
    assert.equal(res.status, 201);
    const submissionId = await submissionIdByKey(res.idempotencyKey);

    // Insert a legacy contact_submissions row with NO outbox record
    await pool.execute(
        'INSERT INTO contact_submissions (request_key, request_hash, sender_name, email, subject, category, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [randomUUID(), 'a'.repeat(64), 'Legacy Sender', legacyEmail, 'Old subject', 'other', 'Legacy message prior to outbox']
    );

    const [claimA, claimB] = await Promise.all([
        claimDueOutbox({ limit: 1, submissionId }),
        claimDueOutbox({ limit: 1, submissionId }),
    ]);
    assert.equal(claimA.length + claimB.length, 1);

    await assert.rejects(() => claimDueOutbox({ limit: 0 }), RangeError);
    await assert.rejects(() => claimDueOutbox({ limit: 26 }), RangeError);
    await assert.rejects(() => claimDueOutbox({ limit: '1; DROP TABLE contact_email_outbox' }), RangeError);

    // 4 concurrent workers draining 3 additional due submissions must send each item at most once
    const batchEmails = [];
    for (let i = 0; i < 3; i += 1) {
        const em = `batch-${i}.${run}@rentnest.example`;
        batchEmails.push(em);
        createdEmails.push(em);
        const created = await postContact({
            name: `Batch ${i}`,
            email: em,
            subject: `Batch claim ${i}`,
            category: 'feedback',
            message: `Concurrent worker batch test message ${i}.`,
        });
        assert.equal(created.status, 201);
    }
    const batchIds = [];
    for (const em of batchEmails) {
        const [[row]] = await pool.execute('SELECT id FROM contact_submissions WHERE email = ?', [em]);
        batchIds.push(row.id);
    }
    const [pendingBefore] = await pool.execute("SELECT submission_id FROM contact_email_outbox WHERE status = 'pending'");
    const eligibleIds = pendingBefore.map(r => r.submission_id);
    const [b1, b2, b3, b4] = await Promise.all([
        claimDueOutbox({ limit: 1 }),
        claimDueOutbox({ limit: 1 }),
        claimDueOutbox({ limit: 1 }),
        claimDueOutbox({ limit: 1 }),
    ]);
    const claimedIds = [...b1, ...b2, ...b3, ...b4].map(r => r.submission_id);
    assert.equal(new Set(claimedIds).size, claimedIds.length);
    assert.ok(claimedIds.length >= 3);
    for (const id of claimedIds) assert.ok(eligibleIds.includes(id));

    // Ensure legacy row was not retroactively queued or claimed
    const [legacyClaims] = await pool.execute(
        'SELECT o.id FROM contact_email_outbox o JOIN contact_submissions s ON s.id = o.submission_id WHERE s.email = ?',
        [legacyEmail]
    );
    assert.equal(legacyClaims.length, 0);
});

test('header injection payloads are rejected and HTML escaping and error classification are safe', async () => {
    const badName = await postContact({
        name: 'Attacker\r\nBcc: evil@example.test',
        email: 'safe.' + run + '@rentnest.example',
        subject: 'Valid subject',
        category: 'other',
        message: 'Attempting header injection via name field.',
    });
    assert.equal(badName.status, 400);
    assert.ok(badName.data.errors.name);

    const badSubject = await postContact({
        name: 'Normal Name',
        email: 'safe.' + run + '@rentnest.example',
        subject: 'Subject\nBcc: evil@example.test',
        category: 'other',
        message: 'Attempting header injection via subject field.',
    });
    assert.equal(badSubject.status, 400);
    assert.ok(badSubject.data.errors.subject);

    assert.throws(() => buildContactNotificationEmail({
        id: 1,
        sender_name: 'Name',
        email: 'bad\r\n@example.test',
        subject: 'Subj',
        category: 'other',
        message: 'Hello world test message',
        created_at: new Date(),
    }, { recipientEmail: testRecipient, from: testFrom }));

    assert.equal(escapeHtml('<a href="x">\'&</a>'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;');
    assert.equal(classifyMailError({ code: 'EAUTH' }), 'SMTP_AUTH_FAILED');
    assert.equal(classifyMailError({ code: 'ETIMEDOUT', command: 'DATA' }), 'SMTP_DELIVERY_AMBIGUOUS');
});

test('Nodemailer generates a private envelope and Reply-To with a local stream transport', async () => {
    const nodemailer = require('nodemailer');
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, disableFileAccess: true, disableUrlAccess: true });
    const testSender = 'stream-test@rentnest.example';
    const message = buildContactNotificationEmail({
        id: 123, sender_name: 'Synthetic sender', email: testSender, subject: 'Synthetic message',
        message: 'No email is sent by this transport.', category: 'feedback', created_at: new Date(),
    }, { from: testFrom, recipientEmail: testRecipient });
    const generated = await transport.sendMail(message);
    assert.deepEqual(generated.envelope.to, [testRecipient]);
    assert.ok(generated.message.toString().includes('Reply-To: Synthetic sender <' + testSender + '>'));
    assert.ok(!generated.envelope.to.includes(testSender));
});
