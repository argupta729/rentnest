const pool = require('../config/db');
const transaction = require('../services/transaction');
const { lockUser, reserve, QuotaExceeded } = require('../services/quotas');
const { tenantInquiries } = require('../config/abuseConfig');
const { positiveId, pageNumber, pageResult, pageOffset, perPage, limitOffset } = require('../utils/pagination');

function message(value) {
    if (typeof value !== 'string') return null;
    const text = value.replace(/\r\n/g, '\n').trim();
    if (text.length < 10 || text.length > 1000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return null;
    return text;
}

const missingListing = res => res.status(404).json({ message: 'Listing not found.' });
const missingInquiry = res => res.status(404).json({ message: 'Inquiry not found.' });
const invalidMessage = res => res.status(400).json({ message: 'Enter between 10 and 1,000 characters.' });

exports.send = async (req, res) => {
    const propertyId = positiveId(req.params.propertyId);
    if (!propertyId) return missingListing(res);
    const text = message(req.body?.message);
    if (!text) return invalidMessage(res);
    try {
        const [result] = await transaction(async db => {
            await lockUser(db, req.user.id);
            const [[{ total, retry }]] = await db.execute(`SELECT COUNT(*) AS total,
                TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), UTC_DATE() + INTERVAL 1 DAY) AS retry
                FROM inquiries WHERE tenant_id = ? AND UNIX_TIMESTAMP(created_at) >=
                    UNIX_TIMESTAMP(NOW()) - TIMESTAMPDIFF(SECOND, UTC_DATE(), UTC_TIMESTAMP())`, [req.user.id]);
            if (total >= tenantInquiries) throw new QuotaExceeded(Math.max(1, retry));
            const result = await db.execute(`
                INSERT INTO inquiries (property_id, tenant_id, message)
                SELECT p.id, ?, ? FROM properties p WHERE p.id = ? AND p.published = TRUE
            `, [req.user.id, text, propertyId]);
            if (result[0].affectedRows) await reserve({ inquiry: 1 }, db);
            return result;
        });
        if (!result.affectedRows) return missingListing(res);
        res.status(201).json({ id: result.insertId, message: 'Inquiry sent.' });
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        res.status(409).json({ message: 'You already sent an inquiry for this home. Check your inquiry history.' });
    }
};

exports.status = async (req, res) => {
    const propertyId = positiveId(req.params.propertyId);
    if (!propertyId) return missingListing(res);
    const [[inquiry]] = await pool.execute(
        'SELECT id, replied_at FROM inquiries WHERE property_id = ? AND tenant_id = ?', [propertyId, req.user.id]
    );
    res.json({ inquiry: inquiry || null });
};

exports.list = async (req, res) => {
    const page = pageNumber(req.query.page);
    if (!page) return res.status(400).json({ message: 'Invalid page.' });
    const owner = req.user.role === 'owner';
    const where = owner ? 'p.owner_id = ?' : 'i.tenant_id = ?';
    const from = 'FROM inquiries i JOIN properties p ON p.id = i.property_id ' +
        'JOIN users tenant ON tenant.id = i.tenant_id WHERE ' + where;
    const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total ' + from, [req.user.id]);
    const [rows] = await pool.execute(`
        SELECT i.id, i.property_id, p.title AS property_title, p.published, i.message, i.reply,
            i.replied_at, i.created_at${owner ? ', tenant.name AS tenant_name' : ''}
        ${from} ORDER BY i.id DESC ${limitOffset(perPage, pageOffset(page))}
    `, [req.user.id]);
    res.json(pageResult(rows, total, page));
};

exports.reply = async (req, res) => {
    const inquiryId = positiveId(req.params.id);
    if (!inquiryId) return missingInquiry(res);
    const text = message(req.body?.message);
    if (!text) return invalidMessage(res);
    const [result] = await pool.execute(`
        UPDATE inquiries i JOIN properties p ON p.id = i.property_id
        SET i.reply = ?, i.replied_at = CURRENT_TIMESTAMP
        WHERE i.id = ? AND p.owner_id = ? AND i.reply IS NULL
    `, [text, inquiryId, req.user.id]);
    if (result.affectedRows) return res.sendStatus(204);
    const [[inquiry]] = await pool.execute(`
        SELECT i.id FROM inquiries i JOIN properties p ON p.id = i.property_id
        WHERE i.id = ? AND p.owner_id = ?
    `, [inquiryId, req.user.id]);
    if (!inquiry) return missingInquiry(res);
    res.status(409).json({ message: 'This inquiry already has a reply.' });
};
