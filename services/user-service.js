const UserModel = require('../models/user-models');

class UserService {
    findUser(filter) {
        return UserModel.findOne(filter);
    }

    findById(id) {
        return UserModel.findById(id);
    }

    createUser(data) {
        return UserModel.create(data);
    }
}

module.exports = new UserService();
