const { randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { startSession, clearSession } = require('../middleware/session');
const { reserve } = require('../services/quotas');
const { verifyChallenge } = require('../services/challenge');

const workFactor = 12;
const dummyPasswordHash = bcrypt.hashSync(randomBytes(32).toString('hex'), workFactor);

function credentials(body) {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!email || email.length > 254 || /[\x00-\x1f\x7f]/.test(email) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || Buffer.byteLength(password) > 72) {
        return null;
    }
    return { email, password };
}

exports.register = async (req, res) => {
    const input = credentials(req.body);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const role = req.body?.role ?? 'tenant';
    if (!input || !name || name.length > 80 || /[\r\n\0\x00-\x1f\x7f]/.test(name) ||
        input.password.length < 12 || !['tenant', 'owner'].includes(role)) {
        return res.status(400).json({
            message: 'Enter a name, valid email, supported account type and a password of at least 12 characters and at most 72 bytes.',
        });
    }
    await reserve({ registration: 1 });
    let verified;
    try { verified = await verifyChallenge(req.body?.challengeToken, 'register'); }
    catch { return res.status(503).json({ message: 'Verification is temporarily unavailable. Please try again.' }); }
    if (!verified) return res.status(400).json({ message: 'Complete the verification again and resubmit.' });
    try {
        const hash = await bcrypt.hash(input.password, workFactor);
        await pool.execute(
            'INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
            [name, input.email, hash, role]
        );
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'This email already has an account.' });
        }
        throw error;
    }
    res.status(201).json({ message: 'Account created. You can sign in now.' });
};

exports.login = async (req, res) => {
    const input = credentials(req.body);
    if (!input) return res.status(400).json({ message: 'Enter a valid email and password.' });
    const [[record]] = await pool.execute(
        'SELECT id, name, email, password, role FROM users WHERE email = ?', [input.email]
    );
    const valid = await bcrypt.compare(input.password, record?.password || dummyPasswordHash);
    if (!record || !valid) return res.status(401).json({ message: 'Email or password is incorrect.' });
    const { id, name, email, role } = record;
    const user = { id, name, email, role };
    const csrfToken = await startSession(user, res);
    res.json({ user, csrfToken });
};

exports.session = (req, res) => {
    res.json({ user: req.user, csrfToken: req.session.csrf });
};

exports.sessionStatus = (req, res) => {
    if (!req.user || !req.session) {
        return res.json({ authenticated: false });
    }
    return res.json({ authenticated: true, user: req.user, csrfToken: req.session.csrf });
};

exports.logout = async (req, res) => {
    await pool.execute('DELETE FROM sessions WHERE id = ?', [req.session.id]);
    clearSession(res);
    res.sendStatus(204);
};
