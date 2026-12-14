const mysql = require('mysql2/promise');
const { database } = require('../config/env');

async function main() {
    const [action, id, extra] = process.argv.slice(2);
    if (extra || !(action === 'list' && !id) &&
        !(['show', 'resolve'].includes(action) && /^[1-9]\d{0,18}$/.test(id || ''))) {
        throw new Error('Usage: npm run support -- list | show ID | resolve ID');
    }
    const user = process.env.CONTACT_OPERATOR_DB_USER;
    const password = process.env.CONTACT_OPERATOR_DB_PASSWORD;
    if (!user || !password || user === database.user) throw new Error('A separate support database account is required.');
    const connection = await mysql.createConnection({ ...database, user, password });
    try {
        if (action === 'list') {
            const [rows] = await connection.query(
                "SELECT id, subject, category, created_at FROM contact_submissions WHERE status = 'open' ORDER BY id LIMIT 25"
            );
            console.log(JSON.stringify(rows, null, 2));
        } else if (action === 'show') {
            const [[row]] = await connection.execute(
                'SELECT id, sender_name, email, subject, category, message, status, created_at, resolved_at FROM contact_submissions WHERE id = ?', [id]
            );
            if (!row) throw new Error('Submission not found.');
            console.log(JSON.stringify(row, null, 2));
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
