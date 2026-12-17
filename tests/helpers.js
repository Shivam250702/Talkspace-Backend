process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_TOKEN_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_TOKEN_SECRET = 'test-refresh-secret';
process.env.HASH_SECRET = 'test-hash-secret';
process.env.BASE_URL = 'http://localhost:5500';
process.env.RATE_LIMIT_DISABLED = 'true';

const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { io: ioClient } = require('socket.io-client');

async function startTestServer() {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    const createApp = require('../app');
    const initSocket = require('../socket');
    const app = createApp();
    const server = http.createServer(app);
    const io = initSocket(server);
    await new Promise((resolve) => server.listen(0, resolve));
    const url = `http://localhost:${server.address().port}`;

    return {
        app,
        url,
        async stop() {
            require('../socket/presence')._reset();
            io.close();
            await new Promise((resolve) => server.close(resolve));
            await mongoose.disconnect();
            await mongo.stop();
        },
    };
}

async function clearDb() {
    const collections = await mongoose.connection.db.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
    require('../socket/presence')._reset();
}

// Creates a user straight in the DB and returns a Cookie header for it.
async function makeUser({ name = 'Test User', activated = true, phone } = {}) {
    const UserModel = require('../models/user-models');
    const tokenService = require('../services/token-service');
    const user = await UserModel.create({
        phone: phone || `+9198${Math.floor(10000000 + Math.random() * 89999999)}`,
        name,
        activated,
        avatar: activated ? '/storage/test.png' : undefined,
    });
    const { accessToken, refreshToken } = tokenService.generateTokens(user._id);
    await tokenService.storeRefreshToken(refreshToken, user._id);
    return { user, id: String(user._id), cookie: `accessToken=${accessToken}; refreshToken=${refreshToken}` };
}

function connect(url, cookie) {
    return ioClient(url, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
        extraHeaders: cookie ? { cookie } : {},
    });
}

function once(socket, event, timeout = 3000) {
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeout);
        socket.once(event, (data) => {
            clearTimeout(t);
            resolve(data);
        });
    });
}

function emitAck(socket, event, payload) {
    return new Promise((resolve) => socket.emit(event, payload, resolve));
}

// Resolves once `event` arrives with a payload matching `predicate`.
function waitFor(socket, event, predicate, timeout = 3000) {
    return new Promise((resolve, reject) => {
        const handler = (data) => {
            if (predicate(data)) {
                clearTimeout(t);
                socket.off(event, handler);
                resolve(data);
            }
        };
        const t = setTimeout(() => {
            socket.off(event, handler);
            reject(new Error(`timed out waiting for ${event}`));
        }, timeout);
        socket.on(event, handler);
    });
}

module.exports = { startTestServer, clearDb, makeUser, connect, once, emitAck, waitFor };
