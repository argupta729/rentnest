const categories = new Set(['account', 'listing', 'inquiry', 'feedback', 'other']);
const headerControlChars = /[\r\n\x00-\x1f\x7f]/;
const bodyControlChars = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

function singleLineField(value, min, max) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (text.length < min || text.length > max || headerControlChars.test(text)) return null;
    return text;
}

function messageField(value, min, max) {
    if (typeof value !== 'string') return null;
    const normalized = value.replace(/\r\n/g, '\n').trim();
    if (normalized.length < min || normalized.length > max || bodyControlChars.test(normalized)) return null;
    return normalized;
}

module.exports = function validateContact(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const name = singleLineField(body.name, 2, 100);
    const email = singleLineField(body.email, 3, 254);
    const subject = singleLineField(body.subject, 3, 140);
    const message = messageField(body.message, 10, 4000);
    const errors = {};
    if (!name) errors.name = 'Enter your full name using 2 to 100 characters.';
    const parts = email?.split('@');
    if (!email || !/^[^\s@]+@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d]{2,63}$/i.test(email) || parts[0].length > 64)
        errors.email = 'Enter a valid email address.';
    if (!subject) errors.subject = 'Enter a subject using 3 to 140 characters.';
    if (!categories.has(body.category)) errors.category = 'Choose a message category.';
    if (!message) errors.message = 'Enter a message using 10 to 4,000 characters.';
    return { errors, values: [name, email, subject, body.category, message] };
};
