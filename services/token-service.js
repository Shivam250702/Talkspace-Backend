const jwt = require('jsonwebtoken');
const config = require('../config');
const RefreshModel = require('../models/refresh-model');

class TokenService {
    generateTokens(userId) {
        const payload = { _id: String(userId) };
        const accessToken = jwt.sign(payload, config.accessSecret, {
            expiresIn: Math.floor(config.accessTokenTtlMs / 1000),
        });
        const refreshToken = jwt.sign(
            { ...payload, jti: require('crypto').randomUUID() },
            config.refreshSecret,
            { expiresIn: Math.floor(config.refreshTokenTtlMs / 1000) }
        );
        return { accessToken, refreshToken };
    }

    storeRefreshToken(token, userId) {
        return RefreshModel.create({
            token,
            userId,
            expiresAt: new Date(Date.now() + config.refreshTokenTtlMs),
        });
    }

    verifyAccessToken(token) {
        return jwt.verify(token, config.accessSecret);
    }

    verifyRefreshToken(token) {
        return jwt.verify(token, config.refreshSecret);
    }

    findRefreshToken(userId, token) {
        return RefreshModel.findOne({ userId, token });
    }

    // Swaps one session's token for its successor; other devices keep theirs.
    rotateRefreshToken(oldToken, newToken) {
        return RefreshModel.updateOne(
            { token: oldToken },
            { token: newToken, expiresAt: new Date(Date.now() + config.refreshTokenTtlMs) }
        );
    }

    removeToken(token) {
        return RefreshModel.deleteOne({ token });
    }
}

module.exports = new TokenService();
