const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const inquiries = require('../controllers/inquiryController');
const { sameOrigin, requireSession, requireCsrf, requireRole } = require('../middleware/session');

const limitWrites = rateLimit({
    windowMs: 10 * 60 * 1000, limit: 20,
    keyGenerator: req => String(req.user.id),
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Too many inquiries or replies. Please try again shortly.' },
});
const write = [sameOrigin, requireSession, requireCsrf, limitWrites];
const tenant = requireRole('tenant');
const owner = requireRole('owner');

router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});
router.get('/', requireSession, inquiries.list);
router.get('/property/:propertyId', requireSession, tenant, inquiries.status);
router.post('/property/:propertyId', write, tenant, inquiries.send);
router.post('/:id/reply', write, owner, inquiries.reply);

module.exports = router;
