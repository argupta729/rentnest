const { createHash } = require('node:crypto');
const { readdir, readFile } = require('node:fs/promises');
const path = require('node:path');
const pool = require('../backend/src/config/db');

async function migrate() {
    const connection = await pool.getConnection();
    const lock = 'rentnest:migrations:' + process.env.DB_NAME;
    try {
        const [[{ acquired }]] = await connection.execute('SELECT GET_LOCK(?, 15) AS acquired', [lock]);
        if (acquired !== 1) throw new Error('Could not acquire migration lock');
        await connection.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version VARCHAR(100) PRIMARY KEY,
                checksum CHAR(64) NOT NULL,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        const directory = path.join(__dirname, '../database/migrations');
        for (const version of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) {
            const sql = await readFile(path.join(directory, version), 'utf8');
            const checksum = createHash('sha256').update(sql).digest('hex');
            const [[applied]] = await connection.execute(
                'SELECT checksum FROM schema_migrations WHERE version = ?', [version]
            );
            if (applied) {
                if (applied.checksum !== checksum) throw new Error('Migration checksum changed for ' + version);
                continue;
            }
            await connection.query(sql);
            await connection.execute(
                'INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)', [version, checksum]
            );
            console.log('Applied ' + version);
        }
    } finally {
        try {
            await connection.execute('SELECT RELEASE_LOCK(?)', [lock]);
        } finally {
            connection.release();
        }
    }
}

if (require.main === module) {
    migrate().catch(error => {
        console.error('Migration failed:', error.code || error.message);
        process.exitCode = 1;
    }).finally(() => pool.end());
}

module.exports = migrate;
