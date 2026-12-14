const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const { sameOrigin } = require('../middleware/session');
const { submit } = require('../controllers/contactController');

const limit = rateLimit({
    limit: 8, windowMs: 15 * 60 * 1000, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Too many messages from this connection. Try again in a few minutes.' },
});
router.post('/', sameOrigin, limit, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
}, submit);

module.exports = router;
