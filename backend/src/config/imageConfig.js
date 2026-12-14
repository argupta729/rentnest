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

module.exports = {
    driver,
    maxImages: limit('IMAGE_MAX_COUNT', 8, 8),
    maxBytes: limit('IMAGE_MAX_MIB', 4, 8) * 1024 * 1024,
    maxDimension: limit('IMAGE_MAX_DIMENSION', 5000, 8192),
};
