const tokenService = require('../services/token-service');
const userService = require('../services/user-service');

// Requires a valid access-token cookie. Sets req.user = { _id }.
async function authMiddleware(req, res, next) {
    const { accessToken } = req.cookies;
    if (!accessToken) {
        return res.status(401).json({ message: 'Not signed in' });
    }
    try {
        const data = tokenService.verifyAccessToken(accessToken);
        req.user = { _id: data._id };
        return next();
    } catch {
        return res.status(401).json({ message: 'Invalid or expired token' });
    }
}

// Requires a finished profile (name + avatar). Run after authMiddleware.
async function requireActivated(req, res, next) {
    try {
        const user = await userService.findById(req.user._id);
        if (!user) return res.status(401).json({ message: 'User not found' });
        if (!user.activated) return res.status(403).json({ message: 'Finish setting up your profile first' });
        req.userDoc = user;
        return next();
    } catch (err) {
        return next(err);
    }
}

module.exports = authMiddleware;
module.exports.requireActivated = requireActivated;
