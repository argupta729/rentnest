const mysql = require('mysql2/promise');
const { database } = require('../backend/src/config/env');

async function main() {
    const [action, id, extra] = process.argv.slice(2);
    const needsId = ['show', 'resolve', 'retry-mail'].includes(action);
    const noId = ['list', 'mail-status'].includes(action);
    if (extra || (!noId && !(needsId && /^[1-9]\d{0,18}$/.test(id || ''))) || (noId && id)) {
        throw new Error('Usage: npm run support -- list | show ID | resolve ID | mail-status | retry-mail ID');
    }
    const user = process.env.CONTACT_OPERATOR_DB_USER;
    const password = process.env.CONTACT_OPERATOR_DB_PASSWORD;
    if (!user || !password || user === database.user) throw new Error('A separate support database account is required.');
    const connection = await mysql.createConnection({ ...database, user, password });
    try {
        if (action === 'list') {
            const [rows] = await connection.query(
                `SELECT c.id, c.subject, c.category, c.created_at,
                        o.status AS email_status, o.attempt_count AS email_attempts, o.last_error_code AS email_error
                 FROM contact_submissions c
                 LEFT JOIN contact_email_outbox o ON o.submission_id = c.id
                 WHERE c.status = 'open'
                 ORDER BY c.id LIMIT 25`
            );
            console.log(JSON.stringify(rows, null, 2));
        } else if (action === 'show') {
            const [[row]] = await connection.execute(
                `SELECT c.id, c.sender_name, c.email, c.subject, c.category, c.message, c.status, c.created_at, c.resolved_at,
                        o.status AS email_status, o.attempt_count AS email_attempts, o.max_attempts AS email_max_attempts,
                        o.last_attempt_at AS email_last_attempt_at, o.sent_at AS email_sent_at,
                        o.next_attempt_at AS email_next_attempt_at, o.last_error_code AS email_error
                 FROM contact_submissions c
                 LEFT JOIN contact_email_outbox o ON o.submission_id = c.id
                 WHERE c.id = ?`, [id]
            );
            if (!row) throw new Error('Submission not found.');
            console.log(JSON.stringify(row, null, 2));
        } else if (action === 'mail-status') {
            const [rows] = await connection.query(
                `SELECT o.submission_id, c.subject, o.status, o.attempt_count, o.max_attempts,
                        o.last_attempt_at, o.next_attempt_at, o.sent_at, o.last_error_code
                 FROM contact_email_outbox o
                 JOIN contact_submissions c ON c.id = o.submission_id
                 WHERE o.status IN ('pending', 'processing', 'failed')
                 ORDER BY o.id DESC LIMIT 25`
            );
            console.log(JSON.stringify(rows, null, 2));
        } else if (action === 'retry-mail') {
            const [result] = await connection.execute(
                `UPDATE contact_email_outbox
                 SET status = 'pending', attempt_count = 0, next_attempt_at = CURRENT_TIMESTAMP,
                     locked_at = NULL, lock_token = NULL, last_error_code = NULL
                 WHERE submission_id = ? AND status IN ('failed', 'pending')
                     AND (last_error_code IS NULL OR last_error_code NOT IN ('DELIVERY_AMBIGUOUS', 'SMTP_DELIVERY_AMBIGUOUS'))`, [id]
            );
            console.log(result.affectedRows ? 'Queued email notification for retry.' : 'No retryable email notification for that reference.');
        } else {
            const [result] = await connection.execute(
                "UPDATE contact_submissions SET status = 'resolved', resolved_at = NOW() WHERE id = ? AND status = 'open'", [id]
            );
            console.log(result.affectedRows ? 'Marked resolved.' : 'No open submission with that reference.');
        }
    } finally {
        await connection.end();
    }
}

main().catch(error => {
    console.error(error.code || error.message);
    process.exitCode = 1;
});
