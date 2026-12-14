const { production } = require('./env');

const emailPattern = /^[^\s@<>]+@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d]{2,63}$/i;
const controlChars = /[\r\n\0\x00-\x1f\x7f]/;

function parseBooleanFlag(name, fallback = false) {
    const raw = process.env[name];
    if (raw === undefined || raw === '') return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    throw new Error(`${name} must be "true" or "false"`);
}

function parseMailbox(value) {
    if (!value || controlChars.test(value)) return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 320) return null;
    const bracketed = trimmed.match(/^(?:"?([^"<>]{1,100})"?\s+)?<([^<>]+)>$/);
    const address = bracketed ? bracketed[2].trim() : trimmed;
    const parts = address.split('@');
    if (!emailPattern.test(address) || parts[0].length > 64) return null;
    return trimmed;
}

function parsePort(value, fallback) {
    if (value === undefined || value === '') return fallback;
    const num = Number(value);
    if (!Number.isInteger(num) || num < 1 || num > 65535) {
        throw new Error('SMTP_PORT must be a valid TCP port');
    }
    return num;
}

function readMailConfig() {
    const enabled = parseBooleanFlag('MAIL_ENABLED', false);
    const secure = parseBooleanFlag('SMTP_SECURE', false);
    const port = parsePort(process.env.SMTP_PORT, secure ? 465 : 587);
    const host = (process.env.SMTP_HOST || '').trim();
    const user = (process.env.SMTP_USER || '').trim();
    const password = process.env.SMTP_PASSWORD || '';
    const recipientRaw = (process.env.CONTACT_RECIPIENT_EMAIL || '').trim();
    const fromRaw = (process.env.MAIL_FROM || '').trim();

    if (recipientRaw && (!parseMailbox(recipientRaw) || recipientRaw.includes('<'))) {
        throw new Error('CONTACT_RECIPIENT_EMAIL must be a valid email address');
    }
    if (fromRaw && !parseMailbox(fromRaw)) {
        throw new Error('MAIL_FROM must be a valid sender email address');
    }
    if (host && controlChars.test(host)) {
        throw new Error('SMTP_HOST contains invalid characters');
    }
    if ((user && !password) || (!user && password)) {
        throw new Error('SMTP_USER and SMTP_PASSWORD must both be set when authenticating');
    }
    if (enabled) {
        if (!recipientRaw) throw new Error('CONTACT_RECIPIENT_EMAIL is required when MAIL_ENABLED=true');
        if (!fromRaw) throw new Error('MAIL_FROM is required when MAIL_ENABLED=true');
        if (!host) throw new Error('SMTP_HOST is required when MAIL_ENABLED=true');
    }

    return {
        enabled,
        recipientEmail: recipientRaw,
        from: fromRaw,
        smtp: {
            host,
            port,
            secure,
            requireTLS: production && !secure,
            auth: user ? { user, pass: password } : undefined,
        },
    };
}

// Validate static environment configuration on startup.
readMailConfig();

module.exports = { readMailConfig, parseMailbox };
