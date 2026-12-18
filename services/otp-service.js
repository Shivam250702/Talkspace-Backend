const crypto = require('crypto');
const config = require('../config');
const hashService = require('./hash-service');
const logger = require('../utils/logger');
const HttpError = require('../utils/http-error');

let twilioClient = null;
function getTwilio() {
    if (!twilioClient && config.sms.sid && config.sms.token) {
        twilioClient = require('twilio')(config.sms.sid, config.sms.token);
    }
    return twilioClient;
}

let mailer = null;
function getMailer() {
    if (!mailer && config.smtp.host) {
        mailer = require('nodemailer').createTransport({
            host: config.smtp.host,
            port: config.smtp.port,
            secure: config.smtp.port === 465,
            auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
        });
    }
    return mailer;
}

class OtpService {
    generateOtp() {
        // 6 digits, 100000-999999 inclusive.
        return crypto.randomInt(100000, 1000000);
    }

    // Signs "<identifier>.<otp>.<expires>" so the server stays stateless.
    createHash(identifier, otp, expires) {
        return hashService.hashOtp(`${identifier}.${otp}.${expires}`);
    }

    verifyOtp(identifier, otp, hashWithExpiry) {
        const [hashedOtp, expires] = String(hashWithExpiry).split('.');
        if (!hashedOtp || !expires || Date.now() > Number(expires)) {
            return { valid: false, reason: 'OTP expired, request a new one' };
        }
        const computed = this.createHash(identifier, otp, expires);
        const a = Buffer.from(computed, 'hex');
        const b = Buffer.from(hashedOtp, 'hex');
        const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
        return valid ? { valid: true } : { valid: false, reason: 'Invalid OTP' };
    }

    async send({ phone, email }, otp) {
        const minutes = Math.round(config.otpTtlMs / 60000);
        const body = `Your TalkSpace code is ${otp}. It is valid for ${minutes} minutes.`;

        if (phone && getTwilio()) {
            await getTwilio().messages.create({ to: phone, from: config.sms.from, body });
            return 'sms';
        }
        if (email && getMailer()) {
            await getMailer().sendMail({
                from: config.smtp.from,
                to: email,
                subject: 'Your TalkSpace login code',
                text: body,
            });
            return 'email';
        }
        if (config.otpDevLog) {
            // Development only: no SMS/SMTP configured, so print it for the developer.
            logger.warn({ to: phone || email, otp }, 'DEV OTP (not sent, OTP_DEV_LOG=true)');
            return 'log';
        }
        throw new HttpError(503, `${phone ? 'SMS' : 'Email'} delivery is not configured`);
    }
}

module.exports = new OtpService();
