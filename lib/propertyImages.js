const { createHash } = require('node:crypto');
const pool = require('../config/db');

function apiImage(key) {
    return '/api/property-images/' + key;
}

async function rowsForListing(id, db = pool) {
    const [rows] = await db.execute(
        'SELECT id, storage_key, alt_text, created_at FROM property_images WHERE property_id = ? ORDER BY display_order', [id]
    );
    return rows;
}

function manifest(rows) {
    return {
        imageRevision: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
        images: rows.map(row => ({ id: row.id, url: apiImage(row.storage_key), alt: row.alt_text })),
    };
}

module.exports = { rowsForListing, manifest, apiImage };
