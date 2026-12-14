const { production } = require('./env');

function limit(name, fallback, max) {
    const value = Number(process.env[name] || fallback);
    if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error('Invalid ' + name);
    return value;
}

const driver = process.env.IMAGE_STORAGE_DRIVER || (production ? 'disabled' : 'local');
if (!['disabled', 'local', 's3'].includes(driver) || (production && driver === 'local')) {
    throw new Error('Use S3 or disabled image storage in production.');
}
const legacyOrigin = process.env.LEGACY_IMAGE_ORIGIN || '';
const parsedOrigin = URL.parse(legacyOrigin);
if (legacyOrigin && (parsedOrigin?.protocol !== 'https:' || parsedOrigin.origin !== legacyOrigin)) {
    throw new Error('LEGACY_IMAGE_ORIGIN must be one HTTPS origin');
}

module.exports = {
    driver,
    legacyOrigin,
    maxImages: limit('IMAGE_MAX_COUNT', 8, 8),
    maxBytes: limit('IMAGE_MAX_MIB', 4, 4) * 1024 * 1024,
    maxDimension: limit('IMAGE_MAX_DIMENSION', 5000, 8192),
};
