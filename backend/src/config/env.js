const { readFileSync } = require('node:fs');
const { isIP } = require('node:net');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '../../..');
require('dotenv').config({ path: path.join(projectRoot, '.env'), quiet: true });

function resolveProjectPath(filePath) {
    return path.isAbsolute(filePath) ? filePath : path.resolve(projectRoot, filePath);
}

const production = process.env.NODE_ENV === 'production';

function required(name) {
    const value = process.env[name];
    if (!value) throw new Error(name + ' is required');
    return value;
}

function port(value, fallback) {
    const number = Number(value || fallback);
    if (!Number.isInteger(number) || number < 1 || number > 65535) {
        throw new Error('Invalid TCP port');
    }
    return number;
}

function boundedInt(value, fallback, min, max, label) {
    if (value === undefined || value === '') return fallback;
    const number = Number(value);
    if (!Number.isInteger(number) || number < min || number > max) {
        throw new Error(`${label} must be an integer between ${min} and ${max}`);
    }
    return number;
}

const originValue = required('APP_ORIGIN');
const origin = URL.parse(originValue);
if (!origin || origin.origin !== originValue || !['http:', 'https:'].includes(origin.protocol) ||
    (production && origin.protocol !== 'https:')) {
    throw new Error('APP_ORIGIN must be an origin and must use HTTPS in production');
}

const jwtSecret = required('JWT_SECRET');
if (Buffer.byteLength(jwtSecret) < 32) throw new Error('JWT_SECRET must be at least 32 bytes');

const databaseHost = required('DB_HOST');
const databaseTLS = process.env.DB_TLS === 'true';
if (production && !databaseTLS) throw new Error('Production MySQL requires DB_TLS=true');
if (databaseTLS && isIP(databaseHost)) {
    throw new Error('DB_HOST must be a DNS hostname matching the MySQL TLS certificate');
}
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 5');
}
const connectTimeout = boundedInt(process.env.DB_CONNECT_TIMEOUT_MS, 15000, 1000, 30000, 'DB_CONNECT_TIMEOUT_MS');

module.exports = {
    projectRoot,
    production,
    host: process.env.HOST || '127.0.0.1',
    port: port(process.env.PORT, 5002),
    origin: origin.origin,
    trustProxyHops,
    jwtSecret,
    database: {
        host: databaseHost,
        port: port(process.env.DB_PORT, 3307),
        user: required('DB_USER'),
        password: required('DB_PASSWORD'),
        database: required('DB_NAME'),
        connectTimeout,
        ssl: databaseTLS ? {
            ca: process.env.DB_CA_FILE ? readFileSync(resolveProjectPath(process.env.DB_CA_FILE)) : undefined,
            rejectUnauthorized: true,
            verifyIdentity: true,
        } : undefined,
        serverPublicKey: process.env.DB_PUBLIC_KEY_FILE
            ? readFileSync(resolveProjectPath(process.env.DB_PUBLIC_KEY_FILE)) : undefined,
        allowPublicKeyRetrieval: !production && ['127.0.0.1', '::1'].includes(databaseHost),
    },
};
