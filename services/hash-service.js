const crypto = require('crypto');
const config = require('../config');

class HashService {
    hashOtp(data) {
        return crypto.createHmac('sha256', config.hashSecret).update(data).digest('hex');
    }
}

module.exports = new HashService();
