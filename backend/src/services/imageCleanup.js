const pool = require('../config/db');
const { storage } = require('./imageStorage');

async function cleanKey(key) {
    const [[row]] = await pool.execute(`
        SELECT c.storage_key FROM property_image_cleanup c
        LEFT JOIN property_images i ON i.storage_key = c.storage_key
        WHERE c.storage_key = ? AND c.delete_after <= NOW() AND i.id IS NULL
    `, [key]);
    if (!row || !storage) return false;
    await storage.remove(key);
    await pool.execute('DELETE FROM property_image_cleanup WHERE storage_key = ?', [key]);
    return true;
}

async function cleanDue(limit = 50) {
    const [rows] = await pool.execute('SELECT storage_key FROM property_image_cleanup WHERE delete_after <= NOW() ORDER BY delete_after LIMIT ?', [limit]);
    const results = await Promise.allSettled(rows.map(row => cleanKey(row.storage_key)));
    return { removed: results.filter(result => result.status === 'fulfilled' && result.value).length,
        errors: results.filter(result => result.status === 'rejected').length };
}

module.exports = { cleanKey, cleanDue };
