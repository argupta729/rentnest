const { randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { jwtSecret, production, origin } = require('../config/env');

const cookieName = production ? '__Host-rentnest' : 'rentnest_session';
const cookieOptions = { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
const sessionSeconds = 60 * 60 * 8;
const issuer = 'rentnest';
const audience = 'rentnest-web';

function sameOrigin(req, res, next) {
    if (req.get('origin') !== origin) {
        return res.status(403).json({ message: 'Request origin is not allowed.' });
    }
    next();
}

async function startSession(user, res) {
    const id = randomUUID();
    const csrf = randomBytes(32).toString('hex');
    const token = jwt.sign({ csrf }, jwtSecret, {
        algorithm: 'HS256', issuer, audience, expiresIn: sessionSeconds, jwtid: id,
        subject: String(user.id),
    });
    await pool.execute('DELETE FROM sessions WHERE expires_at <= CURRENT_TIMESTAMP');
    await pool.execute(
        'INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, TIMESTAMPADD(SECOND, ?, CURRENT_TIMESTAMP))',
        [id, user.id, sessionSeconds]
    );
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionSeconds * 1000 });
    return csrf;
}

function clearSession(res) {
    res.clearCookie(cookieName, cookieOptions);
}

async function authenticateRequest(req) {
    const prefix = cookieName + '=';
    const cookie = req.get('cookie')?.split(';').map(part => part.trim())
        .find(part => part.startsWith(prefix));
    if (!cookie) return null;
    let claims;
    try {
        claims = jwt.verify(cookie.slice(prefix.length), jwtSecret, {
            algorithms: ['HS256'], issuer, audience,
        });
    } catch {
        return null;
    }
    if (typeof claims.jti !== 'string' || !/^\d+$/.test(claims.sub) ||
        !/^[a-f0-9]{64}$/.test(claims.csrf)) {
        return null;
    }
    const [[user]] = await pool.execute(`
        SELECT u.id, u.name, u.email, u.role
        FROM sessions s JOIN users u ON s.user_id = u.id
        WHERE s.id = ? AND u.id = ? AND s.expires_at > CURRENT_TIMESTAMP
    `, [claims.jti, Number(claims.sub)]);
    if (!user) return null;
    return {
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
        session: { id: claims.jti, csrf: claims.csrf },
    };
}

async function optionalSession(req, _res, next) {
    const auth = await authenticateRequest(req);
    if (auth) {
        req.user = auth.user;
        req.session = auth.session;
    }
    next();
}

async function requireSession(req, res, next) {
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ message: 'Please sign in to continue.' });
    req.user = auth.user;
    req.session = auth.session;
    next();
}

function requireCsrf(req, res, next) {
    const provided = req.get('x-csrf-token') || '';
    if (!/^[a-f0-9]{64}$/.test(provided) ||
        !timingSafeEqual(Buffer.from(provided), Buffer.from(req.session.csrf))) {
        return res.status(403).json({ message: 'Session verification failed. Refresh and try again.' });
    }
    next();
}

function requireRole(role) {
    return (req, res, next) => {
        if (req.user.role !== role) {
            return res.status(403).json({ message: 'Your account cannot perform this action.' });
        }
        next();
    };
}

module.exports = { sameOrigin, startSession, clearSession, optionalSession, requireSession, requireCsrf, requireRole };
