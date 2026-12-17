const logger = require('../utils/logger');

function notFound(req, res) {
    res.status(404).json({ message: 'Not found' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ message: 'Request is too large' });
    }
    if (err.name === 'CastError') {
        return res.status(400).json({ message: 'Invalid id' });
    }
    const status = err.status || 500;
    if (status >= 500) {
        logger.error({ err, path: req.path }, 'Unhandled error');
    }
    return res.status(status).json({ message: status >= 500 ? 'Something went wrong' : err.message });
}

module.exports = { notFound, errorHandler };
