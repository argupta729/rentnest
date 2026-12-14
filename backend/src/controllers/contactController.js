const { createHash } = require('node:crypto');
const validateContact = require('../validators/contactValidation');
const { persistContactSubmission, sendImmediateForSubmission } = require('../services/contactOutbox');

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
    const requestKey = key.toLowerCase();
    const requestHash = createHash('sha256').update(JSON.stringify(validation.values)).digest('hex');
    const persisted = await persistContactSubmission({
        requestKey,
        requestHash,
        values: validation.values,
    });
    if (persisted.conflict) {
        return res.status(409).json({ message: 'Start a new request before sending a different message.' });
    }
    if (!persisted.created) {
        return res.json({
            id: persisted.id,
            received: true,
            notificationStatus: persisted.notificationStatus,
        });
    }
    let notificationStatus = 'pending';
    try {
        notificationStatus = await sendImmediateForSubmission(persisted.id);
    } catch (error) {
        console.error('Support email dispatch deferred:', error.code || error.name || 'UNKNOWN');
    }
    return res.status(201).json({
        id: persisted.id,
        received: true,
        notificationStatus,
    });
};
