const config = require('../config');
const otpService = require('../services/otp-service');
const userService = require('../services/user-service');
const tokenService = require('../services/token-service');
const UserDto = require('../dtos/user-dto');
const HttpError = require('../utils/http-error');

function setAuthCookies(res, { accessToken, refreshToken }) {
    res.cookie('accessToken', accessToken, { ...config.cookie, maxAge: config.accessTokenTtlMs });
    res.cookie('refreshToken', refreshToken, { ...config.cookie, maxAge: config.refreshTokenTtlMs });
}

function clearAuthCookies(res) {
    // Browsers only clear a cookie when the attributes match the ones it was set with.
    res.clearCookie('accessToken', config.cookie);
    res.clearCookie('refreshToken', config.cookie);
}

class AuthController {
    async sendOtp(req, res) {
        const { phone, email } = req.body;
        const identifier = phone || email;
        const otp = otpService.generateOtp();
        const expires = Date.now() + config.otpTtlMs;
        const hash = otpService.createHash(identifier, otp, expires);

        const channel = await otpService.send({ phone, email }, otp);

        // Only the signed hash goes back. The code itself never leaves the server
        // except through SMS/email. In local development with OTP_DEV_LOG=true (never
        // in production, see config.otpDevLog) it is also returned so the sign-in
        // screen can show it.
        const body = { hash: `${hash}.${expires}`, phone, email, channel };
        if (config.otpDevLog && channel === 'log') {
            body.devOtp = String(otp);
        }
        res.json(body);
    }

    async verifyOtp(req, res) {
        const { otp, hash, phone, email } = req.body;
        const identifier = phone || email;

        const result = otpService.verifyOtp(identifier, otp, hash);
        if (!result.valid) {
            throw new HttpError(400, result.reason);
        }

        const filter = phone ? { phone } : { email };
        let user = await userService.findUser(filter);
        if (!user) {
            user = await userService.createUser(filter);
        }

        const tokens = tokenService.generateTokens(user._id);
        await tokenService.storeRefreshToken(tokens.refreshToken, user._id);
        setAuthCookies(res, tokens);

        res.json({ user: new UserDto(user), auth: true });
    }

    async refresh(req, res) {
        // ?soft=1 is the app's check on page load: "not signed in" is a normal
        // answer there, so it comes back as 200 instead of a 401 error.
        const soft = req.query.soft === '1';
        const signedOut = (message) => {
            if (soft) {
                clearAuthCookies(res);
                res.json({ user: null, auth: false });
                return null;
            }
            throw new HttpError(401, message);
        };

        const { refreshToken: oldToken } = req.cookies;
        if (!oldToken) return signedOut('Not signed in');

        let userData;
        try {
            userData = tokenService.verifyRefreshToken(oldToken);
        } catch {
            return signedOut('Invalid token');
        }

        const stored = await tokenService.findRefreshToken(userData._id, oldToken);
        if (!stored) return signedOut('Invalid token');

        const user = await userService.findById(userData._id);
        if (!user) return signedOut('User not found');

        const tokens = tokenService.generateTokens(user._id);
        await tokenService.rotateRefreshToken(oldToken, tokens.refreshToken);
        setAuthCookies(res, tokens);

        res.json({ user: new UserDto(user), auth: true });
    }

    async logout(req, res) {
        const { refreshToken } = req.cookies;
        if (refreshToken) {
            await tokenService.removeToken(refreshToken);
        }
        clearAuthCookies(res);
        res.json({ user: null, auth: false });
    }

    async me(req, res) {
        const user = await userService.findById(req.user._id);
        if (!user) throw new HttpError(404, 'User not found');
        res.json({ user: new UserDto(user), auth: true });
    }
}

module.exports = new AuthController();
