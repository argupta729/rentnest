const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const properties = require('../controllers/propertyController');
const { sameOrigin, requireSession, requireCsrf, requireRole } = require('../middleware/session');

const owner = requireRole('owner');
const tenant = requireRole('tenant');
const writeLimit = rateLimit({
    windowMs: 60 * 1000, limit: 45,
    keyGenerator: req => String(req.user.id),
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Too many changes. Please try again shortly.' },
});
const write = [sameOrigin, requireSession, requireCsrf, writeLimit];
const privateRead = [requireSession, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
}];

router.get('/', properties.getAllProperties);
router.get('/mine', privateRead, owner, properties.mine);
router.get('/image-settings', privateRead, owner, properties.imageSettings);
router.get('/mine/:id', privateRead, owner, properties.myDetails);
router.get('/saved', privateRead, tenant, properties.saved);
router.get('/saved-status', privateRead, tenant, properties.savedStatus);
router.put('/saved/:id', write, tenant, properties.save);
router.delete('/saved/:id', write, tenant, properties.unsave);
router.get('/:id', properties.details);
router.post('/', write, owner, properties.addProperty);
router.put('/:id', write, owner, properties.update);
router.patch('/:id/publication', write, owner, properties.publish);

module.exports = router;
