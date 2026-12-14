const { randomUUID } = require('node:crypto');
const sharp = require('sharp');
const pool = require('../config/db');
const transaction = require('../services/transaction');
const { positiveId } = require('../utils/pagination');
const { maxImages, maxDimension } = require('../config/imageConfig');
const { keyPattern, storage } = require('../services/imageStorage');
const { cleanKey } = require('../services/imageCleanup');
const { manifest, rowsForListing } = require('../services/propertyImages');
const { requireSession } = require('../middleware/session');
const { reserve } = require('../services/quotas');
const { legacyImageCharge, maxManagedObjectBytes, reserveImageObject } = require('../services/imageBudget');

class ImageError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function validateGallery(payload, files) {
    if (!payload || !/^[a-f0-9]{64}$/.test(payload.revision || '') || !Array.isArray(payload.images) ||
        payload.images.length > maxImages) throw new ImageError(400, 'Invalid gallery order or image count.');
    const ids = new Set();
    const indices = new Set();
    for (const item of payload.images) {
        if (!item || typeof item.alt !== 'string' || item.alt.length > 160 || item.alt.includes('\0')) {
            throw new ImageError(400, 'Image descriptions must be at most 160 characters.');
        }
        if (Number.isSafeInteger(item.id) && item.id > 0 && item.file === undefined && !ids.has(item.id)) {
            ids.add(item.id);
        } else if (item.id === undefined && Number.isSafeInteger(item.file) && item.file >= 0 &&
            item.file < files.length && !indices.has(item.file)) {
            indices.add(item.file);
        } else throw new ImageError(400, 'Invalid or duplicate image reference.');
    }
    if (indices.size !== files.length) throw new ImageError(400, 'Every uploaded file needs a gallery position.');
}

async function encode(input) {
    const jpeg = input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff;
    const png = input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const webp = input.subarray(0, 4).toString() === 'RIFF' && input.subarray(8, 12).toString() === 'WEBP';
    if (!jpeg && !png && !webp) throw new ImageError(415, 'Only JPEG, PNG and WebP photographs are supported.');
    try {
        const image = sharp(input, { limitInputPixels: maxDimension ** 2, failOn: 'warning' });
        const metadata = await image.metadata();
        if (metadata.width > maxDimension || metadata.height > maxDimension || (metadata.pages || 1) > 1) {
            throw new ImageError(400, `Use a still photograph no larger than ${maxDimension} pixels on either side.`);
        }
        return await image.autoOrient().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 82 }).toBuffer();
    } catch (error) {
        if (error instanceof ImageError) throw error;
        throw new ImageError(400, 'The photograph could not be read or exceeds the supported dimensions.');
    }
}

async function cleanup(keys) {
    await Promise.allSettled(keys.map(key => cleanKey(key)));
}

exports.requireImageOwner = async (req, res, next) => {
    const id = positiveId(req.params.id);
    const [[listing]] = id ? await pool.execute('SELECT id FROM properties WHERE id = ? AND owner_id = ?', [id, req.user.id]) : [[]];
    if (!listing) return res.status(404).json({ message: 'Listing not found.' });
    if (!storage) return res.status(503).json({ message: 'Photo storage is unavailable.' });
    req.imagePropertyId = id;
    next();
};

exports.update = async (req, res, next) => {
    const staged = [];
    const removed = [];
    let committing = false;
    try {
        let payload;
        try { payload = JSON.parse(req.body?.manifest); }
        catch { throw new ImageError(400, 'Invalid gallery request.'); }
        const files = req.files || [];
        validateGallery(payload, files);
        if (files.length) await reserve({ upload_bytes: files.reduce((sum, file) => sum + file.size, 0) });
        for (const file of files) {
            const bytes = await encode(file.buffer);
            const key = randomUUID() + '.webp';
            if (bytes.length > maxManagedObjectBytes) throw new ImageError(413, 'The optimized photo is too large.');
            await reserveImageObject(key, bytes.length);
            staged.push(key);
            try { await storage.put(key, bytes); }
            catch { throw new ImageError(503, 'Photo storage is unavailable. Your gallery was kept.'); }
        }
        const id = req.imagePropertyId;
        const gallery = await transaction(async db => {
            const [[owner]] = await db.execute('SELECT id FROM properties WHERE id = ? AND owner_id = ? FOR UPDATE', [id, req.user.id]);
            if (!owner) throw new ImageError(404, 'Listing not found.');
            const previous = await rowsForListing(id, db);
            if (payload.revision !== manifest(previous).imageRevision)
                throw new ImageError(409, 'Photos changed in another session. Reload before saving photos.');
            const byId = new Map(previous.map(row => [row.id, row]));
            if (payload.images.some(item => item.id && !byId.has(item.id))) throw new ImageError(400, 'Invalid gallery photo.');
            const kept = new Set(payload.images.map(item => item.id));
            for (const item of previous.filter(item => !kept.has(item.id))) {
                await db.execute('INSERT INTO property_image_cleanup (storage_key, delete_after) VALUES (?, NOW())', [item.storage_key]);
                removed.push(item.storage_key);
            }
            await db.execute('DELETE FROM property_images WHERE property_id = ?', [id]);
            for (const [index, item] of payload.images.entries()) {
                const original = byId.get(item.id);
                const key = original ? original.storage_key : staged[item.file];
                await db.execute('INSERT INTO property_images (id, property_id, storage_key, alt_text, display_order, created_at) VALUES (?, ?, ?, ?, ?, COALESCE(?, NOW()))',
                    [item.id ?? null, id, key, item.alt.trim(), index, original?.created_at ?? null]);
            }
            for (const key of staged) await db.execute('DELETE FROM property_image_cleanup WHERE storage_key = ?', [key]);
            const result = manifest(await rowsForListing(id, db));
            committing = true;
            return result;
        });
        await cleanup(removed);
        res.json(gallery);
    } catch (error) {
        // A dropped connection during COMMIT can leave its outcome unknown. The durable
        // queue handles that case without risking paths which may have just become live.
        if (!committing && staged.length) {
            await Promise.allSettled(staged.map(key => pool.execute(
                'UPDATE property_image_cleanup SET delete_after = NOW() WHERE storage_key = ?', [key]
            )));
            await cleanup(staged);
        }
        if (error instanceof ImageError) return res.status(error.status).json({ message: error.message });
        next(error);
    } finally {
        req.releaseImageUpload();
    }
};

exports.read = async (req, res, next) => {
    const key = req.params.key;
    if (!storage || !keyPattern.test(key)) return res.sendStatus(404);
    const [[row]] = await pool.execute(`
        SELECT p.published, p.owner_id, m.bytes FROM property_images i JOIN properties p ON p.id = i.property_id
        LEFT JOIN managed_image_objects m ON m.storage_key = i.storage_key
        WHERE i.storage_key = ?
    `, [key]);
    if (!row) return res.sendStatus(404);
    if (!row.published && !req.user) {
        res.set('Cache-Control', 'private, no-store');
        return requireSession(req, res, () => next());
    }
    if (!row.published && (req.user.role !== 'owner' || req.user.id !== row.owner_id)) return res.sendStatus(404);
    try {
        await reserve({ image_read: 1, image_read_bytes: row.bytes || legacyImageCharge });
        const bytes = await storage.read(key, row.bytes || legacyImageCharge);
        if (!bytes) return res.sendStatus(404);
        res.set('Cache-Control', row.published ? 'public, max-age=0, must-revalidate' : 'private, no-store');
        return res.type('image/webp').send(bytes);
    } catch (error) {
        next(error);
    }
};
