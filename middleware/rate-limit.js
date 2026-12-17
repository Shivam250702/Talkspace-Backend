const rateLimit = require('express-rate-limit');

const disabled = process.env.RATE_LIMIT_DISABLED === 'true';
const fifteenMinutes = 15 * 60 * 1000;

function limiter(max, message) {
    return rateLimit({
        windowMs: fifteenMinutes,
        limit: max,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        skip: () => disabled,
        message: { message },
    });
}

module.exports = {
    sendOtpLimiter: limiter(5, 'Too many code requests. Try again in 15 minutes.'),
    verifyOtpLimiter: limiter(10, 'Too many attempts. Try again in 15 minutes.'),
    apiLimiter: limiter(600, 'Too many requests. Slow down a little.'),
    reportLimiter: limiter(20, 'Too many reports. Try again later.'),
};
