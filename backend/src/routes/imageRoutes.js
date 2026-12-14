const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const multer = require('multer');
const { maxImages, maxBytes } = require('../config/imageConfig');
const { sameOrigin, requireSession, requireCsrf, requireRole } = require('../middleware/session');
const images = require('../controllers/imageController');
const { imageUploads } = require('../config/abuseConfig');
const { availability, quotaMiddleware } = require('../services/quotas');

const upload = multer({
    limits: { fileSize: maxBytes, files: maxImages, fields: 1, fieldSize: 8192, parts: maxImages + 2 },
}).array('photos', maxImages);
const limit = rateLimit({
    limit: 12, windowMs: 60 * 1000, keyGenerator: req => String(req.user.id),
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Too many photo changes. Try again in a minute.' },
});
let active = 0;
function parse(req, res, next) {
    if (!req.is('multipart/form-data')) return res.status(415).json({ message: 'Send gallery changes as multipart form data.' });
    if (active >= 3) return res.status(503).json({ message: 'Photo uploads are busy. Try again shortly.' });
    active += 1;
    let released = false;
    let processing = false;
    const release = () => {
        if (!released) active -= 1;
        released = true;
    };
    res.once('close', () => { if (!processing) release(); });
    upload(req, res, error => {
        if (!error) {
            if (released) return;
            processing = true;
            req.releaseImageUpload = release;
            return next();
        }
        release();
        const size = error.code === 'LIMIT_FILE_SIZE';
        return res.status(size ? 413 : 400).json({
            message: size ? `Each photo must be ${maxBytes / 1024 / 1024} MB or smaller.` : `Send a valid gallery with at most ${maxImages} photos.`,
        });
    });
}

router.put('/properties/mine/:id/images', sameOrigin, requireSession, requireCsrf, requireRole('owner'),
    availability(imageUploads, 'Photo changes are paused.'), images.requireImageOwner, limit, quotaMiddleware('upload'), parse, images.update);
router.get('/property-images/:key', images.read, images.read);

module.exports = router;
