const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const auth = require('../controllers/authController');
const { sameOrigin, optionalSession, requireSession, requireCsrf } = require('../middleware/session');

const authLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again later.' },
});

router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});
router.post('/register', sameOrigin, authLimit, auth.register);
router.post('/login', sameOrigin, authLimit, auth.login);
router.get('/status', optionalSession, auth.sessionStatus);
router.get('/session', requireSession, auth.session);
router.post('/logout', sameOrigin, requireSession, requireCsrf, auth.logout);

module.exports = router;
