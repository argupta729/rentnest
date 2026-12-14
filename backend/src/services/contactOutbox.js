const { randomUUID } = require('node:crypto');
const pool = require('../config/db');
const transaction = require('./transaction');
const { maintenance } = require('../config/abuseConfig');
const { readMailConfig } = require('../config/mailConfig');
const { classifyMailError, sendContactNotification } = require('./mailService');
const { reserve, QuotaExceeded } = require('./quotas');

function computeBackoffSeconds(attempts, base = 30) {
    return Math.min(Math.round(Math.max(1, base) * 2 ** Math.max(0, attempts - 1)), 3600);
}

async function findContactSubmission(requestKey, requestHash) {
    const [[row]] = await pool.execute('SELECT id, request_hash FROM contact_submissions WHERE request_key = ?', [requestKey]);
    return row && { id: row.id, created: false, conflict: row.request_hash !== requestHash };
}

async function persistContactSubmission({ requestKey, requestHash, values }) {
    try {
        const id = await transaction(async db => {
            const [result] = await db.execute(
                'INSERT INTO contact_submissions (request_key, request_hash, sender_name, email, subject, category, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [requestKey, requestHash, ...values]
            );
            await db.execute('INSERT INTO contact_email_outbox (submission_id) VALUES (?)', [result.insertId]);
            return result.insertId;
        });
        return { id, created: true, conflict: false };
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        const previous = await findContactSubmission(requestKey, requestHash);
        if (!previous) throw error;
        return previous;
    }
}

async function claimDueOutbox({ limit = 10, submissionId = null } = {}) {
    const safeLimit = Math.max(1, Math.min(25, Math.trunc(Number(limit) || 10)));
    const lockToken = randomUUID();
    return transaction(async db => {
        const whereSubmission = submissionId ? 'AND o.submission_id = ? ' : '';
        const [rows] = await db.execute(`
            SELECT o.id, o.submission_id, o.attempt_count, o.max_attempts,
                s.sender_name, s.email, s.subject, s.category, s.message, s.created_at
            FROM contact_email_outbox o JOIN contact_submissions s ON s.id = o.submission_id
            WHERE ((o.status = 'pending' AND o.next_attempt_at <= NOW()) OR
                (o.status = 'processing' AND o.locked_at <= NOW() - INTERVAL 5 MINUTE
                    AND NOT (o.last_error_code <=> 'DELIVERY_STARTED')))
                AND o.attempt_count < o.max_attempts ${whereSubmission}
            ORDER BY o.id LIMIT ? FOR UPDATE OF o SKIP LOCKED`, submissionId ? [submissionId, safeLimit] : [safeLimit]);
        if (!rows.length) return [];
        await db.query("UPDATE contact_email_outbox SET status = 'processing', locked_at = NOW(), lock_token = ? WHERE id IN (?)",
            [lockToken, rows.map(row => row.id)]);
        return rows.map(row => ({ ...row, lock_token: lockToken }));
    });
}

async function finish(row, status, reason, delay, providerId = null) {
    await pool.execute(`UPDATE contact_email_outbox SET status = ?, last_error_code = ?,
        next_attempt_at = TIMESTAMPADD(SECOND, ?, NOW()), sent_at = IF(? = 'sent', NOW(), NULL),
        provider_message_id = ?, locked_at = NULL, lock_token = NULL WHERE id = ? AND lock_token = ?`,
    [status, reason, delay, status, providerId, row.id, row.lock_token]);
}

async function deliverClaimedRow(row, options = {}) {
    const config = readMailConfig();
    if (!config.enabled || maintenance) {
        await finish(row, 'pending', 'MAIL_DISABLED', 0);
        return { outcome: 'skipped' };
    }
    try {
        const started = await transaction(async db => {
            const [result] = await db.execute(`UPDATE contact_email_outbox SET attempt_count = attempt_count + 1,
                last_attempt_at = NOW(), locked_at = NOW(), last_error_code = 'DELIVERY_STARTED'
                WHERE id = ? AND lock_token = ? AND status = 'processing'
                AND attempt_count < max_attempts AND NOT (last_error_code <=> 'DELIVERY_STARTED')`, [row.id, row.lock_token]);
            if (result.affectedRows) await reserve({ email: 1 }, db);
            return result.affectedRows;
        });
        if (!started) return { outcome: 'skipped' };
    } catch (error) {
        if (!(error instanceof QuotaExceeded)) throw error;
        await finish(row, 'pending', 'DAILY_EMAIL_LIMIT', error.seconds + 1);
        return { outcome: 'skipped', quota: true };
    }

    let result;
    try { result = await sendContactNotification({ ...row, id: row.submission_id }, config); }
    catch (error) {
        const code = classifyMailError(error);
        const attempts = row.attempt_count + 1;
        const retryable = ['SMTP_TIMEOUT', 'SMTP_CONNECTION_ERROR', 'SMTP_TRANSIENT', 'HTTPS_TRANSIENT'].includes(code);
        if (!retryable || attempts >= row.max_attempts) {
            await finish(row, 'failed', code, null);
            return { outcome: 'failed' };
        }
        await finish(row, 'pending', code, computeBackoffSeconds(attempts, options.baseDelaySeconds));
        return { outcome: 'retried' };
    }
    // A database failure after provider acceptance leaves DELIVERY_STARTED in
    // place for manual reconciliation. Never infer that the provider did not send.
    await finish(row, 'sent', null, null, result.messageId);
    return { outcome: 'sent' };
}

async function processDueOutbox({ limit = 25, baseDelaySeconds, submissionId } = {}) {
    const config = readMailConfig();
    const summary = { processed: 0, sent: 0, retried: 0, failed: 0, skipped: 0 };
    if (!config.enabled || maintenance) return { ...summary, mailEnabled: false };
    await pool.execute(`UPDATE contact_email_outbox SET status = 'failed', last_error_code = 'DELIVERY_AMBIGUOUS',
        next_attempt_at = NULL, locked_at = NULL, lock_token = NULL WHERE status = 'processing'
        AND locked_at <= NOW() - INTERVAL 5 MINUTE AND last_error_code = 'DELIVERY_STARTED' LIMIT 25`);
    for (let i = 0; i < Math.min(25, limit); i++) {
        const [row] = await claimDueOutbox({ limit: 1, submissionId });
        if (!row) break;
        const result = await deliverClaimedRow(row, { baseDelaySeconds });
        summary.processed += 1;
        summary[result.outcome] += 1;
        if (result.quota) break;
    }
    return summary;
}

module.exports = { computeBackoffSeconds, findContactSubmission, persistContactSubmission, claimDueOutbox, deliverClaimedRow, processDueOutbox };
