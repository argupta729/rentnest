const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const { sameOrigin } = require('../middleware/session');
const { submit } = require('../controllers/contactController');
const { contactEnabled, contactPerIp } = require('../config/abuseConfig');
const { availability } = require('../services/quotas');

const limit = rateLimit({
    limit: contactPerIp, windowMs: 60 * 60000, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Too many messages from this connection. Try again later.' },
});
router.post('/', sameOrigin, availability(contactEnabled, 'The contact form is paused.'), limit, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
}, submit);

module.exports = router;
