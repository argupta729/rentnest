const { turnstile } = require('../config/abuseConfig');

async function verifyChallenge(token, action, config = turnstile, fetchRequest = fetch) {
    if (!config.enabled) return true;
    if (typeof token !== 'string' || !token || token.length > 2048) return false;
    const response = await fetchRequest('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        body: new URLSearchParams({ secret: config.secret, response: token }),
    });
    if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Turnstile verification unavailable');
    }
    const result = await response.json();
    return result.success === true && result.action === action && result.hostname === config.hostname;
}

module.exports = { verifyChallenge };
