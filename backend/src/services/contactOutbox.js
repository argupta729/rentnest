const { randomUUID } = require('node:crypto');
const pool = require('../config/db');
const transaction = require('./transaction');
const { readMailConfig } = require('../config/mailConfig');
const { classifyMailError, sendContactNotification } = require('./mailService');

const defaultBaseDelaySeconds = 30;
const maxDelaySeconds = 3600;
const staleLockMinutes = 5;

function computeBackoffSeconds(attemptCount, baseDelaySeconds = defaultBaseDelaySeconds) {
    const base = Number.isFinite(baseDelaySeconds) && baseDelaySeconds > 0 ? baseDelaySeconds : defaultBaseDelaySeconds;
    return Math.min(Math.round(base * (2 ** Math.max(0, attemptCount - 1))), maxDelaySeconds);
}

async function persistContactSubmission({ requestKey, requestHash, values }) {
    try {
        const id = await transaction(async db => {
            const [result] = await db.execute(
                'INSERT INTO contact_submissions (request_key, request_hash, sender_name, email, subject, category, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [requestKey, requestHash, ...values]
            );
            await db.execute(
                "INSERT INTO contact_email_outbox (submission_id, status, next_attempt_at) VALUES (?, 'pending', CURRENT_TIMESTAMP)",
                [result.insertId]
            );
            return result.insertId;
        });
        return { id, created: true, conflict: false };
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        const [[previous]] = await pool.execute(
            `SELECT s.id, o.status AS outbox_status
             FROM contact_submissions s
             LEFT JOIN contact_email_outbox o ON o.submission_id = s.id
             WHERE s.request_key = ? AND s.request_hash = ?`,
            [requestKey, requestHash]
        );
        if (!previous) return { id: null, created: false, conflict: true };
        return {
            id: previous.id,
            created: false,
            conflict: false,
            notificationStatus: previous.outbox_status === 'sent' ? 'accepted' : 'pending',
        };
    }
}

async function claimDueOutbox({ limit = 10, submissionId = null } = {}) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 10));
    const lockToken = randomUUID();
    return transaction(async db => {
        const whereSubmission = submissionId ? 'AND o.submission_id = ? ' : '';
        const params = submissionId ? [staleLockMinutes, submissionId, safeLimit] : [staleLockMinutes, safeLimit];
        const [rows] = await db.execute(
            `SELECT o.id, o.submission_id, o.attempt_count, o.max_attempts,
                    s.sender_name, s.email, s.subject, s.category, s.message, s.created_at
             FROM contact_email_outbox o
             JOIN contact_submissions s ON s.id = o.submission_id
             WHERE (
                 (o.status = 'pending' AND (o.next_attempt_at IS NULL OR o.next_attempt_at <= NOW()))
                 OR (o.status = 'processing' AND o.locked_at <= TIMESTAMPADD(MINUTE, -?, NOW()))
             )
             AND o.attempt_count < o.max_attempts
             ${whereSubmission}
             ORDER BY o.id ASC
             LIMIT ?
             FOR UPDATE OF o SKIP LOCKED`,
            params
        );
        if (!rows.length) return [];
        const ids = rows.map(row => row.id);
        await db.query(
            "UPDATE contact_email_outbox SET status = 'processing', locked_at = NOW(), lock_token = ? WHERE id IN (?)",
            [lockToken, ids]
        );
        return rows.map(row => ({ ...row, lock_token: lockToken }));
    });
}

async function deliverClaimedRow(row, options = {}) {
    let mailConfig;
    try {
        mailConfig = readMailConfig();
    } catch {
        mailConfig = { enabled: true, invalid: true };
    }

    if (!mailConfig.enabled) {
        await pool.execute(
            `UPDATE contact_email_outbox
             SET status = 'pending', locked_at = NULL, lock_token = NULL, last_error_code = 'MAIL_DISABLED'
             WHERE id = ? AND lock_token = ?`,
            [row.id, row.lock_token]
        );
        return { outcome: 'skipped', reason: 'MAIL_DISABLED' };
    }

    try {
        if (mailConfig.invalid) {
            const err = new Error('Mail configuration is invalid');
            err.code = 'MAIL_CONFIG_INVALID';
            throw err;
        }
        const result = await sendContactNotification(
            {
                id: row.submission_id,
                sender_name: row.sender_name,
                email: row.email,
                subject: row.subject,
                category: row.category,
                message: row.message,
                created_at: row.created_at,
            },
            mailConfig
        );
        if (result.skipped) {
            await pool.execute(
                `UPDATE contact_email_outbox
                 SET status = 'pending', locked_at = NULL, lock_token = NULL, last_error_code = 'MAIL_DISABLED'
                 WHERE id = ? AND lock_token = ?`,
                [row.id, row.lock_token]
            );
            return { outcome: 'skipped', reason: result.reason };
        }
        await pool.execute(
            `UPDATE contact_email_outbox
             SET status = 'sent',
                 attempt_count = attempt_count + 1,
                 last_attempt_at = NOW(),
                 sent_at = NOW(),
                 next_attempt_at = NULL,
                 locked_at = NULL,
                 lock_token = NULL,
                 last_error_code = NULL,
                 provider_message_id = ?
             WHERE id = ? AND lock_token = ?`,
            [result.messageId, row.id, row.lock_token]
        );
        return { outcome: 'sent', messageId: result.messageId };
    } catch (error) {
        const errorCode = classifyMailError(error);
        const attempts = row.attempt_count + 1;
        const exhausted = attempts >= row.max_attempts || errorCode === 'MAIL_CONFIG_INVALID';
        if (exhausted) {
            await pool.execute(
                `UPDATE contact_email_outbox
                 SET status = 'failed',
                     attempt_count = ?,
                     last_attempt_at = NOW(),
                     next_attempt_at = NULL,
                     locked_at = NULL,
                     lock_token = NULL,
                     last_error_code = ?
                 WHERE id = ? AND lock_token = ?`,
                [attempts, errorCode, row.id, row.lock_token]
            );
            return { outcome: 'failed', errorCode };
        }
        const delaySeconds = computeBackoffSeconds(attempts, options.baseDelaySeconds);
        await pool.execute(
            `UPDATE contact_email_outbox
             SET status = 'pending',
                 attempt_count = ?,
                 last_attempt_at = NOW(),
                 next_attempt_at = TIMESTAMPADD(SECOND, ?, NOW()),
                 locked_at = NULL,
                 lock_token = NULL,
                 last_error_code = ?
             WHERE id = ? AND lock_token = ?`,
            [attempts, delaySeconds, errorCode, row.id, row.lock_token]
        );
        return { outcome: 'retried', errorCode, delaySeconds };
    }
}

async function processDueOutbox({ limit = 25, baseDelaySeconds } = {}) {
    let config;
    try {
        config = readMailConfig();
    } catch {
        return { processed: 0, sent: 0, retried: 0, failed: 0, skipped: 0, errorCode: 'MAIL_CONFIG_INVALID' };
    }
    if (!config.enabled) {
        return { processed: 0, sent: 0, retried: 0, failed: 0, skipped: 0, mailEnabled: false };
    }
    const rows = await claimDueOutbox({ limit });
    const summary = { processed: rows.length, sent: 0, retried: 0, failed: 0, skipped: 0 };
    for (const row of rows) {
        const result = await deliverClaimedRow(row, { baseDelaySeconds });
        if (result.outcome === 'sent') summary.sent += 1;
        else if (result.outcome === 'retried') summary.retried += 1;
        else if (result.outcome === 'failed') summary.failed += 1;
        else summary.skipped += 1;
    }
    return summary;
}

async function sendImmediateForSubmission(submissionId, options = {}) {
    let config;
    try {
        config = readMailConfig();
    } catch {
        return 'pending';
    }
    if (!config.enabled) return 'pending';
    const [row] = await claimDueOutbox({ limit: 1, submissionId });
    if (!row) return 'pending';
    const result = await deliverClaimedRow(row, options);
    return result.outcome === 'sent' ? 'accepted' : 'pending';
}

module.exports = {
    computeBackoffSeconds,
    persistContactSubmission,
    claimDueOutbox,
    deliverClaimedRow,
    processDueOutbox,
    sendImmediateForSubmission,
};
