const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const auth = require('../controllers/authController');
const { sameOrigin, optionalSession, requireSession, requireCsrf } = require('../middleware/session');
const { registrationEnabled, registrationPerIp, loginPerIp } = require('../config/abuseConfig');
const { availability, quotaMiddleware } = require('../services/quotas');

const perIp = (windowMs, limit) => rateLimit({
    windowMs, limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again later.' },
});

router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});
router.post('/register', sameOrigin, availability(registrationEnabled, 'Registration is paused.'),
    perIp(60 * 60000, registrationPerIp), auth.register);
router.post('/login', sameOrigin, perIp(15 * 60000, loginPerIp), quotaMiddleware('login'), auth.login);
router.get('/status', optionalSession, auth.sessionStatus);
router.get('/session', requireSession, auth.session);
router.post('/logout', sameOrigin, requireSession, requireCsrf, auth.logout);

module.exports = router;
