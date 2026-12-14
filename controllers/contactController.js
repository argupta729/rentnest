const { createHash } = require('node:crypto');
const pool = require('../config/db');
const validateContact = require('../lib/contactValidation');

exports.submit = async (req, res) => {
    const key = req.get('Idempotency-Key');
    if (!req.is('application/json') || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key || '')
        || (req.body?.website !== undefined && req.body.website !== '')) {
        return res.status(400).json({ message: 'The support request could not be accepted.' });
    }
    const validation = validateContact(req.body);
    if (!validation) return res.status(400).json({ message: 'Enter the requested contact details.' });
    if (Object.keys(validation.errors).length) {
        return res.status(400).json({ message: 'Check the highlighted fields.', errors: validation.errors });
    }
    const hash = createHash('sha256').update(JSON.stringify(validation.values)).digest('hex');
    try {
        const [result] = await pool.execute(
            'INSERT INTO contact_submissions (request_key, request_hash, sender_name, email, subject, category, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [key.toLowerCase(), hash, ...validation.values]
        );
        return res.status(201).json({ id: result.insertId });
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        const [[previous]] = await pool.execute(
            'SELECT id FROM contact_submissions WHERE request_key = ? AND request_hash = ?', [key.toLowerCase(), hash]
        );
        if (!previous) return res.status(409).json({ message: 'Start a new request before sending a different message.' });
        return res.json({ id: previous.id });
    }
};
