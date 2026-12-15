const { ownerProperties, imageUploads, maintenance } = require('../config/abuseConfig');
const { reserve, lockUser, QuotaExceeded } = require('../services/quotas');
const { rowsForListing, manifest } = require('../services/propertyImages');
const { maxImages, maxBytes, legacyOrigin } = require('../config/imageConfig');
const { enabled: imagesEnabled } = require('../services/imageStorage');
const pool = require('../config/db');
const transaction = require('../services/transaction');
const { positiveId, pageNumber, pageResult, pageOffset, perPage, limitOffset } = require('../utils/pagination');

const types = ['Apartment', 'House', 'Studio', 'Villa'];
const furnishings = ['Furnished', 'Semi-furnished', 'Unfurnished'];
const amenities = ['Parking', 'Balcony', 'Lift', 'Air conditioning', 'Power backup', 'Security', 'Pet friendly', 'Gym'];
const sortOrders = {
    newest: 'p.created_at DESC, p.id DESC',
    price_asc: 'p.rent ASC, p.id DESC',
    price_desc: 'p.rent DESC, p.id DESC',
};
const columns = 'p.id, p.title, p.description, p.rent, p.city, p.location, p.property_type, p.bedrooms, p.area_sqft, p.image AS legacy_image, COALESCE((SELECT CONCAT(\'/api/property-images/\', cover.storage_key) FROM property_images cover WHERE cover.property_id = p.id AND cover.display_order = 0), p.image) AS image, p.created_at, pf.furnishing, pf.amenities';
const joinFeatures = 'LEFT JOIN property_features pf ON pf.property_id = p.id';

function text(value, max) {
    return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

function validRent(value) {
    return /^\d{1,8}(\.\d{1,2})?$/.test(value) && Number(value) >= 1;
}

function imageUrl(value) {
    if (!value) return null;
    if (/^\/homes\/[a-z0-9-]+\.jpg$/.test(value)) return value;
    const url = URL.parse(value);
    return url?.protocol === 'https:' && !url.username && !url.password ? url.href : null;
}

function listing(body, defaultPublication) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const title = text(body.title, 100);
    const description = text(body.description, 2000);
    const city = text(body.city, 80);
    const location = text(body.location, 120);
    const image = imageUrl(text(body.image, 500));
    if (!title || !description || !city || !location || !types.includes(body.property_type) ||
        typeof body.rent !== 'number' || !validRent(String(body.rent)) ||
        !Number.isInteger(body.bedrooms) || body.bedrooms < 0 || body.bedrooms > 30 ||
        !Number.isInteger(body.area_sqft) || body.area_sqft < 1 || body.area_sqft > 1000000 ||
        (body.image && (!image || image.length > 500)) ||
        (body.published !== undefined && typeof body.published !== 'boolean') ||
        (body.furnishing != null && !furnishings.includes(body.furnishing)) ||
        (body.amenities !== undefined && (!Array.isArray(body.amenities) ||
            body.amenities.length > amenities.length || !body.amenities.every(item => amenities.includes(item))))) {
        return null;
    }
    return {
        values: [title, description, body.rent, city, location, body.property_type,
            body.bedrooms, body.area_sqft, image, body.published ?? defaultPublication],
        furnishing: body.furnishing,
        amenities: body.amenities && [...new Set(body.amenities)],
    };
}

async function writeFeatures(connection, propertyId, input) {
    if (input.furnishing === undefined && input.amenities === undefined) return;
    const hasFurnishing = input.furnishing !== undefined;
    const hasAmenities = input.amenities !== undefined;
    const furnishing = input.furnishing ?? null;
    const amenitiesJson = JSON.stringify(input.amenities ?? []);
    await connection.execute(`
        INSERT INTO property_features (property_id, furnishing, amenities)
        VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE
            furnishing = IF(?, ?, property_features.furnishing),
            amenities = IF(?, ?, property_features.amenities)
    `, [propertyId, furnishing, amenitiesJson, hasFurnishing, furnishing, hasAmenities, amenitiesJson]);
}

function formatProperty(property) {
    const proposed = property.image || '';
    const external = URL.parse(proposed);
    const isLocal = /^\/homes\/[a-z0-9-]+\.jpg$/.test(proposed) || /^\/api\/property-images\/[0-9a-f-]{36}\.webp$/.test(proposed);
    const isApproved = legacyOrigin && external?.origin === legacyOrigin && !external.username &&
        !external.password && !external.search && !external.hash;
    const formatted = {
        id: property.id,
        title: property.title,
        description: property.description,
        rent: property.rent,
        city: property.city,
        location: property.location,
        property_type: property.property_type,
        bedrooms: property.bedrooms,
        area_sqft: property.area_sqft,
        image: isLocal || isApproved ? proposed : null,
        created_at: property.created_at,
        furnishing: property.furnishing ?? null,
        amenities: typeof property.amenities === 'string' ? JSON.parse(property.amenities) : property.amenities ?? [],
    };
    if (property.published !== undefined) formatted.published = property.published;
    return formatted;
}

function catalogueFilter(query) {
    const page = pageNumber(query.page);
    const { q, city, property_type: type, min_rent: min, max_rent: max, bedrooms, furnishing, sort = 'newest' } = query;
    const order = typeof sort === 'string' && Object.hasOwn(sortOrders, sort) ? sortOrders[sort] : null;
    if (!page || !order ||
        (q !== undefined && (typeof q !== 'string' || q.trim().length > 100)) ||
        (city !== undefined && (typeof city !== 'string' || city.trim().length > 80)) ||
        (type !== undefined && !types.includes(type)) ||
        (furnishing !== undefined && !furnishings.includes(furnishing)) ||
        (min !== undefined && (typeof min !== 'string' || !validRent(min))) ||
        (max !== undefined && (typeof max !== 'string' || !validRent(max))) ||
        (min !== undefined && max !== undefined && Number(min) > Number(max)) ||
        (bedrooms !== undefined && (typeof bedrooms !== 'string' || !/^\d{1,2}$/.test(bedrooms) || Number(bedrooms) > 30))) {
        return null;
    }
    const where = ['p.published = TRUE'];
    const values = [];
    for (const [condition, value] of [
        ['p.city = ?', city?.trim() || undefined],
        ['p.property_type = ?', type],
        ['pf.furnishing = ?', furnishing],
        ['p.rent >= ?', min],
        ['p.rent <= ?', max],
        ['p.bedrooms = ?', bedrooms],
        ["LOCATE(?, CONCAT_WS(' ', p.title, p.city, p.location)) > 0", q?.trim() || undefined],
    ]) {
        if (value === undefined) continue;
        where.push(condition);
        values.push(value);
    }
    return { predicate: where.join(' AND '), values, page, order };
}

const invalid = res => res.status(400).json({ message: 'Check the listing fields and try again.' });
const invalidPage = res => res.status(400).json({ message: 'Invalid page.' });
const missing = res => res.status(404).json({ message: 'Listing not found.' });

exports.getAllProperties = async (req, res) => {
    const filter = catalogueFilter(req.query);
    if (!filter) return res.status(400).json({ message: 'Check the rent range, filters and page number.' });
    const { predicate, values, page, order } = filter;
    const from = ' FROM properties p ' + joinFeatures + ' WHERE ' + predicate;
    const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total' + from, values);
    const [properties] = await pool.execute(
        'SELECT ' + columns + from + ' ORDER BY ' + order + ' ' + limitOffset(perPage, pageOffset(page)),
        values
    );
    res.json({ success: true, count: properties.length, ...pageResult(properties.map(formatProperty), total, page) });
};

exports.details = async (req, res) => {
    const propertyId = positiveId(req.params.id);
    if (!propertyId) return missing(res);
    const [[property]] = await pool.execute(
        'SELECT ' + columns + ' FROM properties p ' + joinFeatures + ' WHERE p.id = ? AND p.published = TRUE',
        [propertyId]
    );
    if (!property) return missing(res);
    const gallery = manifest(await rowsForListing(propertyId));
    res.json({ property: { ...formatProperty(property), images: gallery.images } });
};

exports.mine = async (req, res) => {
    const page = pageNumber(req.query.page);
    if (!page) return invalidPage(res);
    const ownerId = req.user.id;
    const [[{ total, published }]] = await pool.execute(
        'SELECT COUNT(*) AS total, COALESCE(SUM(published = TRUE), 0) AS published FROM properties WHERE owner_id = ?',
        [ownerId]
    );
    const [[{ awaitingReply }]] = await pool.execute(`
        SELECT COUNT(*) AS awaitingReply FROM inquiries i
        JOIN properties p ON p.id = i.property_id WHERE p.owner_id = ? AND i.reply IS NULL
    `, [ownerId]);
    const [properties] = await pool.execute(
        'SELECT ' + columns + ', p.published FROM properties p ' + joinFeatures +
        ' WHERE p.owner_id = ? ORDER BY p.id DESC ' + limitOffset(perPage, pageOffset(page)),
        [ownerId]
    );
    res.json({ ...pageResult(properties.map(formatProperty), total, page),
        stats: { total, published: Number(published), awaitingReply } });
};

exports.myDetails = async (req, res) => {
    const propertyId = positiveId(req.params.id);
    if (!propertyId) return missing(res);
    const [[property]] = await pool.execute(
        'SELECT ' + columns + ', p.published FROM properties p ' + joinFeatures + ' WHERE p.id = ? AND p.owner_id = ?',
        [propertyId, req.user.id]
    );
    if (!property) return missing(res);
    const gallery = manifest(await rowsForListing(propertyId));
    res.json({ property: { ...formatProperty(property), image: property.legacy_image, ...gallery } });
};

exports.addProperty = async (req, res) => {
    const input = listing(req.body, true);
    if (!input) return invalid(res);
    const propertyId = await transaction(async connection => {
        await lockUser(connection, req.user.id);
        const [[{ total }]] = await connection.execute('SELECT COUNT(*) AS total FROM properties WHERE owner_id = ?', [req.user.id]);
        if (total >= ownerProperties) throw new QuotaExceeded(3600, 'This owner has reached the listing limit.');
        await reserve({ property: 1 }, connection);
        const [result] = await connection.execute(`
            INSERT INTO properties
                (title, description, rent, city, location, property_type, bedrooms, area_sqft, image, published, owner_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [...input.values, req.user.id]);
        await writeFeatures(connection, result.insertId, input);
        return result.insertId;
    });
    res.status(201).json({ id: propertyId, ...manifest([]) });
};

exports.update = async (req, res) => {
    const input = listing(req.body, null);
    const propertyId = positiveId(req.params.id);
    if (!propertyId) return missing(res);
    if (!input) return invalid(res);
    const updated = await transaction(async connection => {
        const [result] = await connection.execute(`
            UPDATE properties SET title = ?, description = ?, rent = ?, city = ?, location = ?,
                property_type = ?, bedrooms = ?, area_sqft = ?, image = ?, published = COALESCE(?, published)
            WHERE id = ? AND owner_id = ?
        `, [...input.values, propertyId, req.user.id]);
        if (!result.affectedRows) return false;
        await writeFeatures(connection, propertyId, input);
        return true;
    });
    if (!updated) return missing(res);
    res.sendStatus(204);
};

exports.publish = async (req, res) => {
    const propertyId = positiveId(req.params.id);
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
    const page = pageNumber(req.query.page);
    if (!page) return invalidPage(res);
    const from = ' FROM saved_properties s JOIN properties p ON s.property_id = p.id ' + joinFeatures +
        ' WHERE s.user_id = ? AND p.published = TRUE';
    const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total' + from, [req.user.id]);
    const [properties] = await pool.execute(
        'SELECT ' + columns + from + ' ORDER BY s.created_at DESC, p.id DESC ' + limitOffset(perPage, pageOffset(page)),
        [req.user.id]
    );
    res.json(pageResult(properties.map(formatProperty), total, page));
};

exports.savedStatus = async (req, res) => {
    const ids = typeof req.query.ids === 'string' ? req.query.ids.split(',').map(positiveId) : [];
    if (!ids.length || ids.length > perPage || ids.some(id => !id)) {
        return res.status(400).json({ message: 'Provide up to 12 listing IDs.' });
    }
    const [rows] = await pool.execute(
        'SELECT property_id FROM saved_properties WHERE user_id = ? AND property_id IN (' +
        ids.map(() => '?').join(',') + ')', [req.user.id, ...ids]
    );
    res.json({ ids: rows.map(row => row.property_id) });
};

exports.save = async (req, res) => {
    const propertyId = positiveId(req.params.id);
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
    const propertyId = positiveId(req.params.id);
    if (!propertyId) return missing(res);
    await pool.execute('DELETE FROM saved_properties WHERE user_id = ? AND property_id = ?', [req.user.id, propertyId]);
    res.sendStatus(204);
};

exports.imageSettings = (_req, res) => res.json({ enabled: imagesEnabled && imageUploads && !maintenance, maxImages, maxBytes, legacyOrigin });
