const pool = require('../config/db');
const { storage } = require('./imageStorage');
const transaction = require('./transaction');
const { reserve } = require('./quotas');
const { boundedInt } = require('../utils/pagination');

async function cleanKey(key) {
    const [[row]] = await pool.execute(`
        SELECT c.storage_key FROM property_image_cleanup c
        LEFT JOIN property_images i ON i.storage_key = c.storage_key
        WHERE c.storage_key = ? AND c.delete_after <= NOW() AND i.id IS NULL
    `, [key]);
    if (!row || !storage) return false;
    await reserve({ image_delete: 1 });
    await storage.remove(key);
    await transaction(async db => {
        await db.execute('DELETE FROM managed_image_objects WHERE storage_key = ?', [key]);
        await db.execute('DELETE FROM property_image_cleanup WHERE storage_key = ?', [key]);
    });
    return true;
}

async function cleanDue(limit = 50) {
    const safeLimit = boundedInt(limit, 1, 250, 'Cleanup limit');
    const [rows] = await pool.execute(`SELECT storage_key FROM property_image_cleanup WHERE delete_after <= NOW() ORDER BY delete_after LIMIT ${safeLimit}`);
    let removed = 0;
    let errors = 0;
    for (const row of rows) {
        try { if (await cleanKey(row.storage_key)) removed += 1; }
        catch { errors += 1; }
    }
    return { removed, errors };
}

module.exports = { cleanKey, cleanDue };
