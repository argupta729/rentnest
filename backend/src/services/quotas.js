const transaction = require('./transaction');
const { daily, limit } = require('../config/abuseConfig');

class QuotaExceeded extends Error {
    constructor(seconds, message = 'Usage limit reached. Try again after the indicated wait.') {
        super(message);
        this.seconds = seconds;
    }
}

async function reserve(entries, db) {
    if (!db) return transaction(connection => reserve(entries, connection));
    // Keep the number of rows fixed. An upsert locks each named resource until commit.
    for (const [resource, amount] of Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))) {
        const [name, fallback, max, unit = 1] = daily[resource];
        const ceiling = limit(name, fallback, max) * unit;
        await db.execute('INSERT INTO resource_quotas (resource, utc_day) VALUES (?, UTC_DATE()) ON DUPLICATE KEY UPDATE resource = resource', [resource]);
        const [[state]] = await db.execute(`SELECT IF(utc_day = UTC_DATE(), used, 0) AS used, CAST(UTC_DATE() AS CHAR) AS day,
            TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), UTC_DATE() + INTERVAL 1 DAY) AS retry
            FROM resource_quotas WHERE resource = ? FOR UPDATE`, [resource]);
        if (Number(state.used) + amount > ceiling) throw new QuotaExceeded(Math.max(1, Number(state.retry)));
        await db.execute('UPDATE resource_quotas SET utc_day = ?, used = ? WHERE resource = ?', [state.day, Number(state.used) + amount, resource]);
    }
}

async function lockUser(db, id) {
    await db.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [id]);
}

const quotaMiddleware = resource => async (_req, _res, next) => {
    await reserve({ [resource]: 1 });
    next();
};

function availability(enabled, message) {
    return (_req, res, next) => enabled ? next() : res.status(503).json({ message });
}

module.exports = { QuotaExceeded, reserve, lockUser, quotaMiddleware, availability };
