const mongoose = require('mongoose');
const config = require('./config');
const logger = require('./utils/logger');

async function connectDb(url = config.dbUrl) {
    mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB connection error'));
    await mongoose.connect(url);
    logger.info('DB connected');
}

module.exports = connectDb;
