const nodemailer = require('nodemailer');
const { readMailConfig } = require('../config/mailConfig');

const categoryLabels = {
    account: 'Account',
    listing: 'Listing',
    inquiry: 'Rental inquiry',
    feedback: 'Feedback',
    other: 'Other',
};

const controlChars = /[\r\n\0\x00-\x1f\x7f]/;

let customTransport = null;

function setMailTransport(transport) {
    customTransport = transport;
}

function resetMailTransport() {
    customTransport = null;
}

function stripHeaderControls(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/[\r\n\0\x00-\x1f\x7f]+/g, ' ').trim();
}

function assertSafeHeaderValue(value, label) {
    if (typeof value !== 'string' || !value.trim() || controlChars.test(value)) {
        const error = new Error(`Invalid ${label}`);
        error.code = 'MAIL_CONFIG_INVALID';
        throw error;
    }
    return value.trim();
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatTimestamp(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || '');
    return date.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function buildContactNotificationEmail(submission, mailConfig) {
    const recipient = assertSafeHeaderValue(mailConfig.recipientEmail, 'recipient email');
    const from = assertSafeHeaderValue(mailConfig.from, 'sender address');
    const replyEmail = assertSafeHeaderValue(submission.email, 'reply email');
    const safeSenderName = stripHeaderControls(submission.sender_name);
    const safeSubject = stripHeaderControls(submission.subject);
    const categoryLabel = categoryLabels[submission.category] || 'Support';
    const submittedAt = formatTimestamp(submission.created_at);
    const reference = `#${submission.id}`;
    const subjectLine = `[RentNest Support ${reference}] ${safeSubject}`;

    const text = [
        'RentNest Support Submission',
        '===========================',
        '',
        `Submission reference: ${reference}`,
        `Submitted at:         ${submittedAt}`,
        `Support category:     ${categoryLabel}`,
        `Sender name:          ${safeSenderName}`,
        `Sender email:         ${replyEmail}`,
        `Subject:              ${safeSubject}`,
        '',
        'Message:',
        '--------',
        submission.message,
        '',
        '--',
        'Sent via RentNest Contact Us notification service.',
    ].join('\n');

    const htmlMessage = escapeHtml(submission.message).replace(/\r?\n/g, '<br />');
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(subjectLine)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#f9f7f1;color:#172e28;font-family:'Avenir Next',Avenir,'Segoe UI',sans-serif;line-height:1.55;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background-color:#fffefa;border:1px solid #d9ded4;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background-color:#28533f;padding:18px 24px;color:#fffefa;">
        <p style="margin:0;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;opacity:0.88;">RentNest Support</p>
        <h1 style="margin:6px 0 0;font-family:Georgia,'Times New Roman',serif;font-weight:400;font-size:24px;line-height:1.2;">New Contact Submission ${escapeHtml(reference)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-bottom:20px;font-size:14px;">
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#4f635a;width:160px;font-weight:600;">Reference</td>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#172e28;">${escapeHtml(reference)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#4f635a;font-weight:600;">Sender name</td>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#172e28;">${escapeHtml(safeSenderName)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#4f635a;font-weight:600;">Sender email</td>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#172e28;">${escapeHtml(replyEmail)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#4f635a;font-weight:600;">Category</td>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#172e28;">${escapeHtml(categoryLabel)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#4f635a;font-weight:600;">Subject</td>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#172e28;">${escapeHtml(safeSubject)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#4f635a;font-weight:600;">Submitted at</td>
            <td style="padding:8px 0;border-bottom:1px solid #d9ded4;color:#172e28;">${escapeHtml(submittedAt)}</td>
          </tr>
        </table>
        <div style="background-color:#f9f7f1;border:1px solid #d9ded4;border-radius:6px;padding:16px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#28533f;font-weight:700;">Message</p>
          <p style="margin:0;color:#172e28;font-size:15px;line-height:1.6;">${htmlMessage}</p>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background-color:#eef0e8;border-top:1px solid #d9ded4;font-size:12px;color:#4f635a;">
        Reply directly to this email to respond to ${escapeHtml(safeSenderName)}.
      </td>
    </tr>
  </table>
</body>
</html>`;

    return {
        from,
        to: recipient,
        replyTo: safeSenderName ? { name: safeSenderName, address: replyEmail } : replyEmail,
        subject: subjectLine,
        text,
        html,
        headers: {
            'X-RentNest-Submission-Id': String(submission.id),
            'X-RentNest-Category': stripHeaderControls(submission.category),
        },
    };
}

function classifyMailError(error) {
    const code = String(error?.code || '');
    if (['MAIL_CONFIG_INVALID', 'HTTPS_REJECTED', 'HTTPS_TRANSIENT', 'DELIVERY_AMBIGUOUS'].includes(code)) return code;
    const responseCode = Number(error?.responseCode);
    if (code === 'EAUTH' || responseCode === 535 || responseCode === 534) return 'SMTP_AUTH_FAILED';
    if (responseCode >= 500 && responseCode < 600) return 'SMTP_REJECTED';
    if (responseCode >= 400 && responseCode < 500) return 'SMTP_TRANSIENT';
    if (['DATA', 'DOT'].includes(error?.command)) return 'SMTP_DELIVERY_AMBIGUOUS';
    if (code === 'ETIMEDOUT' || code === 'ESOCKET') return 'SMTP_TIMEOUT';
    if (['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'EHOSTUNREACH', 'EDNS', 'ECONNECTION'].includes(code)) {
        return 'SMTP_CONNECTION_ERROR';
    }
    return 'DELIVERY_AMBIGUOUS';
}

function deliveryError(code) {
    return Object.assign(new Error('Mail transport failed'), { code });
}

function mailbox(value) {
    if (typeof value === 'object') return { email: value.address, name: value.name };
    const match = /^(.*?)<([^<>]+)>$/.exec(value);
    return match ? { email: match[2].trim(), name: stripHeaderControls(match[1]).replace(/^"|"$/g, '') } : { email: value };
}

function httpsTransport(apiKey, fetchRequest = fetch) {
    return { async sendMail(message) {
        let response;
        try {
            response = await fetchRequest('https://api.brevo.com/v3/smtp/email', {
                method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
                headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
                body: JSON.stringify({ sender: mailbox(message.from), to: [mailbox(message.to)],
                    replyTo: mailbox(message.replyTo), subject: message.subject,
                    textContent: message.text, htmlContent: message.html, headers: message.headers }),
            });
        } catch { throw deliveryError('DELIVERY_AMBIGUOUS'); }
        await response.body?.cancel().catch(() => {});
        if (response.ok) return {};
        if (response.status === 429) throw deliveryError('HTTPS_TRANSIENT');
        if (response.status >= 400 && response.status < 500 && response.status !== 408) throw deliveryError('HTTPS_REJECTED');
        throw deliveryError('DELIVERY_AMBIGUOUS');
    } };
}

function resolveTransport(mailConfig) {
    if (customTransport) return customTransport;
    if (mailConfig.provider === 'brevo') return httpsTransport(mailConfig.brevoApiKey);
    return nodemailer.createTransport({
        ...mailConfig.smtp,
        pool: true,
        maxConnections: 1,
        maxRequeues: 0,
        disableFileAccess: true,
        disableUrlAccess: true,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 8000,
    });
}

async function sendContactNotification(submission, configOverride) {
    const mailConfig = configOverride || readMailConfig();
    if (!mailConfig.enabled) {
        return { sent: false, skipped: true, reason: 'MAIL_DISABLED' };
    }
    const message = buildContactNotificationEmail(submission, mailConfig);
    const transport = resolveTransport(mailConfig);
    let timer;
    try {
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => reject(deliveryError('DELIVERY_AMBIGUOUS')), 15000);
        });
        const info = await Promise.race([transport.sendMail(message), deadline]);
        const messageId = typeof info?.messageId === 'string'
            ? stripHeaderControls(info.messageId).slice(0, 255)
            : null;
        return { sent: true, skipped: false, messageId };
    } finally {
        clearTimeout(timer);
        if (!customTransport && typeof transport.close === 'function') {
            transport.close();
        }
    }
}

module.exports = {
    setMailTransport,
    resetMailTransport,
    stripHeaderControls,
    escapeHtml,
    buildContactNotificationEmail,
    classifyMailError,
    httpsTransport,
    sendContactNotification,
};
