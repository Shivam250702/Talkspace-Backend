const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const config = require('./config');
const logger = require('./utils/logger');
const router = require('./routes');
const { notFound, errorHandler } = require('./middleware/error-handler');

function createApp() {
    const app = express();

    if (process.env.TRUST_PROXY) {
        // Needed behind a load balancer so rate limits key on the real client IP.
        app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
    }

    app.use(
        helmet({
            // Avatars under /storage are loaded by the frontend on another origin.
            crossOriginResourcePolicy: { policy: 'cross-origin' },
        })
    );
    app.use(cors({ origin: config.clientOrigins, credentials: true }));
    app.use(cookieParser());
    app.use(express.json({ limit: '4mb' }));
    if (!config.isTest) {
        app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/health' } }));
    }

    app.use('/storage', express.static(path.join(__dirname, 'storage'), { maxAge: '7d' }));
    app.get('/', (req, res) => res.json({ name: 'TalkSpace API', status: 'ok' }));
    app.use(router);

    app.use(notFound);
    app.use(errorHandler);
    return app;
}

module.exports = createApp;
