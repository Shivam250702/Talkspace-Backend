require('dotenv').config();

const isProd = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

function required(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing required environment variable ${name}. See .env.example.`);
    }
    return value;
}

const sameSite = (process.env.COOKIE_SAMESITE || 'lax').toLowerCase();

const config = {
    isProd,
    isTest,
    port: Number(process.env.PORT) || 5500,
    dbUrl: isTest ? process.env.DB_URL : required('DB_URL'),
    accessSecret: required('JWT_ACCESS_TOKEN_SECRET'),
    refreshSecret: required('JWT_REFRESH_TOKEN_SECRET'),
    hashSecret: required('HASH_SECRET'),
    // Public URL of this API, used to build avatar links. Render sets RENDER_EXTERNAL_URL itself.
    baseUrl:
        process.env.BASE_URL ||
        process.env.RENDER_EXTERNAL_URL ||
        `http://localhost:${Number(process.env.PORT) || 5500}`,
    clientOrigins: (process.env.CLIENT_ORIGINS || 'http://localhost:3000')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    cookie: {
        httpOnly: true,
        sameSite,
        // SameSite=None is only accepted by browsers on Secure cookies.
        secure: isProd || sameSite === 'none',
    },
    accessTokenTtlMs: 1000 * 60 * 60, // 1h, matches the JWT expiry
    refreshTokenTtlMs: 1000 * 60 * 60 * 24 * 30, // 30d, matches the JWT expiry
    otpTtlMs: 1000 * 60 * 2,
    otpDevLog: !isProd && process.env.OTP_DEV_LOG === 'true',
    sms: {
        sid: process.env.SMS_SID,
        token: process.env.SMS_AUTH_TOKEN,
        from: process.env.SMS_FROM_NUMBER,
    },
    smtp: {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
        from: process.env.MAIL_FROM || 'TalkSpace <no-reply@example.com>',
    },
    // Web Push. Without both keys, push is off and only in-app notices are sent.
    // Generate a pair with: npx web-push generate-vapid-keys
    vapid: {
        publicKey: process.env.VAPID_PUBLIC_KEY || '',
        privateKey: process.env.VAPID_PRIVATE_KEY || '',
        subject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
    },
    clientUrl: (process.env.CLIENT_ORIGINS || 'http://localhost:3000').split(',')[0].trim(),
    avatarMaxBytes: 2 * 1024 * 1024,
    emptyRoomGraceMs: Number(process.env.EMPTY_ROOM_GRACE_MS) || 1000 * 60 * 5,
};

module.exports = config;
