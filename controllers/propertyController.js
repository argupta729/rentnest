const pool = require('../config/db');

const types = ['Apartment', 'House', 'Studio', 'Villa'];
const columns = 'p.id, p.title, p.description, p.rent, p.city, p.location, p.property_type, p.bedrooms, p.area_sqft, p.image, p.created_at';
const perPage = 12;

function text(value, max) {
    return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

function id(value) {
    const parsed = Number(value);
    return typeof value === 'string' && /^[1-9]\d*$/.test(value) && parsed <= 4294967295 ? parsed : null;
}

function imageUrl(value) {
    if (!value) return null;
    if (/^\/homes\/[a-z0-9-]+\.jpg$/.test(value)) return value;
    try {
        const url = new URL(value);
        if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    } catch {
        // Invalid URLs receive the same validation response as unsupported URLs.
    }
    return null;
}

function listing(body, defaultPublication) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const title = text(body.title, 100);
    const description = text(body.description, 2000);
    const city = text(body.city, 80);
    const location = text(body.location, 120);
    const imageInput = text(body.image, 500);
    const image = imageUrl(imageInput);
    const rent = Number(body.rent);
    if (!title || !description || !city || !location || !types.includes(body.property_type) ||
        typeof body.rent !== 'number' || !Number.isFinite(rent) || rent < 1 || rent > 99999999.99 ||
        !/^\d+(\.\d{1,2})?$/.test(String(rent)) ||
        !Number.isInteger(body.bedrooms) || body.bedrooms < 0 || body.bedrooms > 30 ||
        !Number.isInteger(body.area_sqft) || body.area_sqft < 1 || body.area_sqft > 1000000 ||
        (body.image && (!image || image.length > 500)) ||
        (body.published !== undefined && typeof body.published !== 'boolean')) return null;
    return [title, description, rent, city, location, body.property_type,
        body.bedrooms, body.area_sqft, image, body.published ?? defaultPublication];
}

const invalid = res => res.status(400).json({ message: 'Check the listing fields and try again.' });
const missing = res => res.status(404).json({ message: 'Listing not found.' });

exports.getAllProperties = async (req, res) => {
    const search = text(req.query.q, 100);
    const city = text(req.query.city, 80);
    const type = text(req.query.property_type, 20);
    const page = req.query.page === undefined ? 1 : id(req.query.page);
    if (!page || page > 10000 ||
        (req.query.q !== undefined && (typeof req.query.q !== 'string' || req.query.q.trim().length > 100)) ||
        (req.query.city !== undefined && (typeof req.query.city !== 'string' || req.query.city.trim().length > 80)) ||
        (req.query.property_type !== undefined && !types.includes(type))) {
        return res.status(400).json({ message: 'Invalid catalogue filters.' });
    }

    const where = ['p.published = TRUE'];
    const values = [];
    if (city) { where.push('p.city = ?'); values.push(city); }
    if (type) { where.push('p.property_type = ?'); values.push(type); }
    if (search) {
        where.push('LOCATE(?, CONCAT_WS(\' \', p.title, p.city, p.location)) > 0');
        values.push(search);
    }
    const predicate = where.join(' AND ');
    const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM properties p WHERE ' + predicate, values);
    const [properties] = await pool.execute(
        'SELECT ' + columns + ' FROM properties p WHERE ' + predicate + ' ORDER BY p.id DESC LIMIT ? OFFSET ?',
        [...values, perPage, (page - 1) * perPage]
    );
    res.json({ success: true, count: properties.length, data: properties, total, page, perPage });
};

exports.details = async (req, res) => {
    const propertyId = id(req.params.id);
    if (!propertyId) return missing(res);
    const [[property]] = await pool.execute(
        'SELECT ' + columns + ' FROM properties p WHERE p.id = ? AND p.published = TRUE',
        [propertyId]
    );
    if (!property) return missing(res);
    res.json({ property });
};

exports.mine = async (req, res) => {
    const [properties] = await pool.execute(
        'SELECT ' + columns + ', p.published FROM properties p WHERE p.owner_id = ? ORDER BY p.id DESC',
        [req.user.id]
    );
    res.json({ data: properties });
};

exports.myDetails = async (req, res) => {
    const propertyId = id(req.params.id);
    if (!propertyId) return missing(res);
    const [[property]] = await pool.execute(
        'SELECT ' + columns + ', p.published FROM properties p WHERE p.id = ? AND p.owner_id = ?',
        [propertyId, req.user.id]
    );
    if (!property) return missing(res);
    res.json({ property });
};

exports.addProperty = async (req, res) => {
    const values = listing(req.body, true);
    if (!values) return invalid(res);
    const [result] = await pool.execute(`
        INSERT INTO properties
            (title, description, rent, city, location, property_type, bedrooms, area_sqft, image, published, owner_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [...values, req.user.id]);
    res.status(201).json({ id: result.insertId });
};

exports.update = async (req, res) => {
    const values = listing(req.body, null);
    const propertyId = id(req.params.id);
    if (!propertyId) return missing(res);
    if (!values) return invalid(res);
    const [result] = await pool.execute(`
        UPDATE properties SET title = ?, description = ?, rent = ?, city = ?, location = ?,
            property_type = ?, bedrooms = ?, area_sqft = ?, image = ?, published = COALESCE(?, published)
        WHERE id = ? AND owner_id = ?
    `, [...values, propertyId, req.user.id]);
    if (!result.affectedRows) return missing(res);
    res.sendStatus(204);
};

exports.publish = async (req, res) => {
    const propertyId = id(req.params.id);
    if (!propertyId) return missing(res);
    if (typeof req.body?.published !== 'boolean') return invalid(res);
    const [result] = await pool.execute(
        'UPDATE properties SET published = ? WHERE id = ? AND owner_id = ?',
        [req.body.published, propertyId, req.user.id]
    );
    if (!result.affectedRows) return missing(res);
    res.sendStatus(204);
};

exports.saved = async (req, res) => {
    const [properties] = await pool.execute(
        'SELECT ' + columns + ' FROM saved_properties s JOIN properties p ON s.property_id = p.id ' +
        'WHERE s.user_id = ? AND p.published = TRUE ORDER BY s.created_at DESC, p.id DESC',
        [req.user.id]
    );
    res.json({ data: properties });
};

exports.save = async (req, res) => {
    const propertyId = id(req.params.id);
    if (!propertyId) return missing(res);
    const [result] = await pool.execute(`
        INSERT INTO saved_properties (user_id, property_id)
        SELECT ?, id FROM properties WHERE id = ? AND published = TRUE
        ON DUPLICATE KEY UPDATE created_at = saved_properties.created_at
    `, [req.user.id, propertyId]);
    if (!result.affectedRows) return missing(res);
    res.sendStatus(204);
};

exports.unsave = async (req, res) => {
    const propertyId = id(req.params.id);
    if (!propertyId) return missing(res);
    await pool.execute('DELETE FROM saved_properties WHERE user_id = ? AND property_id = ?', [req.user.id, propertyId]);
    res.sendStatus(204);
};
