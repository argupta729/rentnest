const express = require('express');
const helmet = require('helmet');
const path = require('node:path');
const pool = require('./config/db');
const { production, trustProxyHops, projectRoot } = require('./config/env');
const authRoutes = require('./routes/authRoutes');
const propertyRoutes = require('./routes/propertyRoutes');
const inquiryRoutes = require('./routes/inquiryRoutes');
const contactRoutes = require('./routes/contactRoutes');
const imageRoutes = require('./routes/imageRoutes');

const app = express();
app.disable('x-powered-by');
if (trustProxyHops) app.set('trust proxy', trustProxyHops);
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            imgSrc: ["'self'", 'https:', 'data:', 'blob:'],
            upgradeInsecureRequests: production ? [] : null,
        },
    },
}));
app.get('/api/health', (_req, res) => res.json({ status: 'alive' }));
app.get('/api/ready', async (_req, res) => {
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
        res.json({ status: 'ready' });
    } catch {
        res.status(503).json({ status: 'unavailable' });
    }
});
app.use('/api', express.json({ limit: '16kb', inflate: false }));
app.use('/api/auth', authRoutes);
app.use('/api', imageRoutes);
app.use('/api/properties', propertyRoutes);
app.use('/api/inquiries', inquiryRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api', (_req, res) => res.status(404).json({ message: 'API route not found.' }));

if (production) {
    const directory = path.join(projectRoot, 'frontend', 'dist');
    app.use(express.static(directory));
    app.get('/{*path}', (req, res, next) => {
        if (!req.accepts('html') || path.extname(req.path)) return next();
        res.sendFile(path.join(directory, 'index.html'));
    });
} else {
    app.get('/', (_req, res) => res.json({ message: 'RentNest API' }));
}
app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
        ? error.status : 500;
    if (status === 500) console.error('Request failed:', error.code || error.name);
    res.status(status).json({ message: status === 500 ? 'Something went wrong.' : 'Invalid request.' });
});

module.exports = app;
