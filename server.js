const http = require('http');
const mongoose = require('mongoose');
const config = require('./config');
const logger = require('./utils/logger');
const connectDb = require('./database');
const createApp = require('./app');
const initSocket = require('./socket');

async function main() {
    await connectDb();

    const app = createApp();
    const server = http.createServer(app);
    const io = initSocket(server);

    server.listen(config.port, () => logger.info(`Listening on port ${config.port}`));

    const shutdown = async (signal) => {
        logger.info(`${signal} received, shutting down`);
        io.close();
        server.close();
        await mongoose.disconnect();
        process.exit(0);
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
}

main().catch((err) => {
    logger.fatal({ err }, 'Failed to start');
    process.exit(1);
});
