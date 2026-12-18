const userService = require('../services/user-service');
const { saveAvatar } = require('../services/avatar-service');
const UserDto = require('../dtos/user-dto');
const HttpError = require('../utils/http-error');

class ActivateController {
    async activate(req, res) {
        const { name, avatar } = req.body;

        const user = await userService.findById(req.user._id);
        if (!user) {
            throw new HttpError(404, 'User not found');
        }
        // The photo is optional: without one, the app shows the default avatar.
        if (avatar) {
            user.avatar = await saveAvatar(avatar);
        }
        user.activated = true;
        user.name = name;
        await user.save();

        res.json({ user: new UserDto(user), auth: true });
    }
}

module.exports = new ActivateController();
