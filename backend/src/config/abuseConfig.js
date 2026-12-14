const { production, origin } = require('./env');

function flag(name, fallback = false) {
    const raw = process.env[name] || String(fallback);
    if (!['true', 'false'].includes(raw)) throw new Error(`Invalid ${name}`);
    return raw === 'true';
}

function limit(name, fallback, maximum) {
    const value = Number(process.env[name] || fallback);
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new Error(`Invalid ${name}`);
    return value;
}

const registrationEnabled = flag('REGISTRATION_ENABLED', !production);
const contactEnabled = flag('CONTACT_ENABLED', !production);
const siteKey = process.env.TURNSTILE_SITE_KEY || '';
const secret = process.env.TURNSTILE_SECRET_KEY || '';
const turnstileEnabled = Boolean(siteKey && secret);
if (Boolean(siteKey) !== Boolean(secret) || (production && (registrationEnabled || contactEnabled) && !turnstileEnabled)) {
    throw new Error('Enabled public forms in production require both Turnstile keys');
}
if (turnstileEnabled && (!/^[a-z0-9_-]{1,100}$/i.test(siteKey) || !/^[a-z0-9_-]{1,128}$/i.test(secret))) {
    throw new Error('Invalid Turnstile configuration');
}

const MiB = 1024 * 1024;
module.exports = {
    flag, limit, MiB,
    registrationEnabled, contactEnabled,
    maintenance: flag('MAINTENANCE_MODE'),
    imageUploads: flag('IMAGE_UPLOAD_ENABLED', !production),
    turnstile: { enabled: turnstileEnabled, siteKey, secret, hostname: new URL(origin).hostname },
    apiPerMinute: limit('API_LIMIT_PER_MINUTE', 60, 600),
    loginPerIp: limit('LOGIN_LIMIT_PER_IP', 5, 40),
    registrationPerIp: limit('REGISTRATION_LIMIT_PER_IP', 3, 40),
    contactPerIp: limit('CONTACT_LIMIT_PER_IP', 3, 40),
    ownerProperties: limit('PROPERTIES_PER_OWNER', 10, 100),
    tenantInquiries: limit('DAILY_INQUIRIES_PER_TENANT', 10, 100),
    managedStorage: limit('TOTAL_STORAGE_LIMIT_MB', 128, 2048) * MiB,
    daily: {
        registration: ['DAILY_REGISTRATION_LIMIT', 25, 500],
        login: ['DAILY_LOGIN_LIMIT', 300, 3000],
        property: ['DAILY_PROPERTY_LIMIT', 25, 500],
        inquiry: ['DAILY_INQUIRY_LIMIT', 75, 1000],
        contact: ['DAILY_CONTACT_LIMIT', 20, 500],
        email: ['DAILY_EMAIL_LIMIT', 30, 500],
        upload: ['DAILY_IMAGE_UPLOAD_ATTEMPTS', 30, 500],
        upload_bytes: ['DAILY_IMAGE_INPUT_LIMIT_MB', 64, 1024, MiB],
        image_read: ['DAILY_IMAGE_READ_LIMIT', 500, 10000],
        image_read_bytes: ['DAILY_IMAGE_READ_LIMIT_MB', 128, 2048, MiB],
        image_delete: ['DAILY_IMAGE_DELETE_LIMIT', 150, 2000],
    },
};
for (const [name, fallback, maximum] of Object.values(module.exports.daily)) limit(name, fallback, maximum);
