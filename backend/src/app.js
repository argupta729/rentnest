const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const pool = require('./config/db');
const { production, trustProxyHops, projectRoot } = require('./config/env');
const authRoutes = require('./routes/authRoutes');
const propertyRoutes = require('./routes/propertyRoutes');
const inquiryRoutes = require('./routes/inquiryRoutes');
const contactRoutes = require('./routes/contactRoutes');
const imageRoutes = require('./routes/imageRoutes');
const { legacyOrigin } = require('./config/imageConfig');
const { apiPerMinute, maintenance, registrationEnabled, contactEnabled, turnstile } = require('./config/abuseConfig');
const { QuotaExceeded } = require('./services/quotas');

const app = express();
app.disable('x-powered-by');
if (trustProxyHops) app.set('trust proxy', trustProxyHops);
app.use((req, res, next) => {
    req.id = randomUUID();
    res.set('X-Request-Id', req.id);
    next();
});
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", ...(turnstile.enabled ? ['https://challenges.cloudflare.com'] : [])],
            frameSrc: turnstile.enabled ? ['https://challenges.cloudflare.com'] : ["'none'"],
            styleSrc: ["'self'"],
            imgSrc: ["'self'", 'data:', 'blob:', ...(legacyOrigin ? [legacyOrigin] : [])],
            connectSrc: ["'self'"],
            fontSrc: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'"],
            upgradeInsecureRequests: production ? [] : null,
        },
    },
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
}));
app.use((req, res, next) => {
    const segments = req.path.split('/');
    if (segments.some(segment => segment.startsWith('.'))) {
        return res.status(404).json({ message: 'Not found.', code: 'NOT_FOUND', requestId: req.id });
    }
    next();
});
app.get('/api/health', (_req, res) => res.json({ status: 'alive' }));
let readiness;
let nextReadiness = 0;
async function checkReadiness() {
    try {
        await pool.execute('SELECT id FROM users LIMIT 0');
        await pool.execute('SELECT id FROM properties LIMIT 0');
        await pool.execute('SELECT user_id FROM saved_properties LIMIT 0');
        await pool.execute('SELECT id FROM sessions LIMIT 0');
        await pool.execute('SELECT property_id FROM property_features LIMIT 0');
        await pool.execute('SELECT id FROM inquiries LIMIT 0');
        await pool.execute('SELECT id FROM contact_submissions LIMIT 0');
        await pool.execute('SELECT id FROM contact_email_outbox LIMIT 0');
        await pool.execute('SELECT id FROM property_images LIMIT 0');
        await pool.execute('SELECT storage_key FROM property_image_cleanup LIMIT 0');
        await pool.execute('SELECT resource FROM resource_quotas LIMIT 0');
        await pool.execute('SELECT storage_key FROM managed_image_objects LIMIT 0');
        return true;
    } catch {
        return false;
    }
}
app.get('/api/ready', async (_req, res) => {
    if (!readiness || Date.now() >= nextReadiness) {
        nextReadiness = Number.POSITIVE_INFINITY;
        readiness = checkReadiness().finally(() => { nextReadiness = Date.now() + 5000; });
    }
    const ready = await readiness;
    res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' });
});
app.use('/api', rateLimit({
    windowMs: 60000, limit: apiPerMinute, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Too many requests. Try again in a minute.' },
}));
app.get('/api/public-config', (_req, res) => res.set('Cache-Control', 'no-store').json({
    registrationEnabled: registrationEnabled && !maintenance,
    contactEnabled: contactEnabled && !maintenance,
    turnstileSiteKey: turnstile.enabled ? turnstile.siteKey : null,
}));
app.use('/api', (req, res, next) => {
    if (!maintenance || ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
        req.path === '/auth/logout' || req.path === '/auth/login') return next();
    res.set('Retry-After', '300').status(503).json({ message: 'Changes are paused for maintenance. Try again shortly.' });
});
app.use('/api', express.json({ limit: '16kb', inflate: false }));
app.use('/api/auth', authRoutes);
app.use('/api', imageRoutes);
app.use('/api/properties', propertyRoutes);
app.use('/api/inquiries', inquiryRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api', (req, res) => res.status(404).json({
    message: 'API route not found.',
    code: 'NOT_FOUND',
    requestId: req.id,
}));

if (production) {
    const directory = path.join(projectRoot, 'frontend', 'dist');
    app.use(express.static(directory, {
        dotfiles: 'ignore',
        index: 'index.html',
        setHeaders(res, filePath) {
            if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        },
    }));
    app.get('/{*path}', (req, res, next) => {
        if (!req.accepts('html') || path.extname(req.path)) return next();
        res.set('Cache-Control', 'no-cache').sendFile(path.join(directory, 'index.html'));
    });
} else {
    app.get('/', (_req, res) => res.json({ message: 'RentNest API' }));
}
app.use((error, req, res, _next) => {
    if (res.headersSent) return req.destroy();
    if (error instanceof QuotaExceeded) {
        return res.set('Retry-After', String(error.seconds)).status(429).json({ message: error.message, code: 'QUOTA_EXCEEDED' });
    }
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
        ? error.status : 500;
    const code = status === 413
        ? 'PAYLOAD_TOO_LARGE'
        : status >= 400 && status < 500
            ? 'INVALID_REQUEST'
            : 'INTERNAL_ERROR';
    if (status === 500) {
        console.error('Request failed', JSON.stringify({
            requestId: req.id,
            method: req.method,
            code,
        }));
    }
    res.status(status).json({
        message: status === 500 ? 'Something went wrong.' : 'Invalid request.',
        code,
        requestId: req.id,
    });
});

module.exports = app;
