const router = require('express').Router();
const mongoose = require('mongoose');
const authController = require('./controllers/auth-controller');
const activateController = require('./controllers/activate-controller');
const roomsController = require('./controllers/rooms-controller');
const usersController = require('./controllers/users-controller');
const reportsController = require('./controllers/reports-controller');
const pushController = require('./controllers/push-controller');
const authMiddleware = require('./middleware/auth-middleware');
const { requireActivated } = authMiddleware;
const validate = require('./middleware/validate');
const { sendOtpLimiter, verifyOtpLimiter, apiLimiter, reportLimiter } = require('./middleware/rate-limit');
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

const signedIn = [authMiddleware, requireActivated];

// Profiles, following and blocking
router.patch('/api/me', signedIn, validate(schemas.updateMe), h(usersController.updateMe));
router.get('/api/blocks', signedIn, h(usersController.blocked));
router.get('/api/users/:userId', signedIn, h(usersController.show));
router.get('/api/users/:userId/followers', signedIn, h(usersController.followers));
router.get('/api/users/:userId/following', signedIn, h(usersController.following));
router.post('/api/users/:userId/follow', signedIn, h(usersController.follow));
router.delete('/api/users/:userId/follow', signedIn, h(usersController.unfollow));
router.post('/api/users/:userId/block', signedIn, h(usersController.block));
router.delete('/api/users/:userId/block', signedIn, h(usersController.unblock));

// Reports
router.post('/api/reports', signedIn, reportLimiter, validate(schemas.report), h(reportsController.create));

// Push notifications
router.get('/api/push/key', signedIn, pushController.key);
router.post('/api/push/subscribe', signedIn, validate(schemas.pushSubscribe), h(pushController.subscribe));
router.delete('/api/push/subscribe', signedIn, validate(schemas.pushUnsubscribe), h(pushController.unsubscribe));

// Rooms
router.post('/api/rooms', signedIn, validate(schemas.createRoom), h(roomsController.create));
router.get('/api/rooms', signedIn, validate(schemas.listRooms, 'query'), h(roomsController.index));
router.get('/api/rooms/upcoming', signedIn, h(roomsController.upcoming));
router.get('/api/rooms/invite/:code', signedIn, h(roomsController.resolveInvite));
router.get('/api/rooms/:roomId', signedIn, h(roomsController.show));
router.delete('/api/rooms/:roomId', signedIn, h(roomsController.end));
router.post('/api/rooms/:roomId/start', signedIn, h(roomsController.start));
router.post('/api/rooms/:roomId/subscribe', signedIn, h(roomsController.subscribe));
router.delete('/api/rooms/:roomId/subscribe', signedIn, h(roomsController.unsubscribe));

module.exports = router;
