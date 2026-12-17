const router = require('express').Router();
const mongoose = require('mongoose');
const authController = require('./controllers/auth-controller');
const activateController = require('./controllers/activate-controller');
const roomsController = require('./controllers/rooms-controller');
const authMiddleware = require('./middleware/auth-middleware');
const { requireActivated } = authMiddleware;
const validate = require('./middleware/validate');
const { sendOtpLimiter, verifyOtpLimiter, apiLimiter } = require('./middleware/rate-limit');
const schemas = require('./validators');
const h = require('./utils/async-handler');

router.get('/api/health', (req, res) => {
    const db = mongoose.connection.readyState === 1;
    res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'degraded', db });
});

router.use('/api', apiLimiter);

// Auth
router.post('/api/send-otp', sendOtpLimiter, validate(schemas.sendOtp), h(authController.sendOtp));
router.post('/api/verify-otp', verifyOtpLimiter, validate(schemas.verifyOtp), h(authController.verifyOtp));
router.get('/api/refresh', h(authController.refresh));
router.post('/api/logout', h(authController.logout));
router.get('/api/me', authMiddleware, h(authController.me));
router.post('/api/activate', authMiddleware, validate(schemas.activate), h(activateController.activate));

// Rooms
const roomAuth = [authMiddleware, requireActivated];
router.post('/api/rooms', roomAuth, validate(schemas.createRoom), h(roomsController.create));
router.get('/api/rooms', roomAuth, validate(schemas.listRooms, 'query'), h(roomsController.index));
router.get('/api/rooms/invite/:code', roomAuth, h(roomsController.resolveInvite));
router.get('/api/rooms/:roomId', roomAuth, h(roomsController.show));
router.delete('/api/rooms/:roomId', roomAuth, h(roomsController.end));

module.exports = router;
