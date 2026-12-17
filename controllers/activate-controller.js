const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Jimp = require('jimp');
const config = require('../config');
const userService = require('../services/user-service');
const UserDto = require('../dtos/user-dto');
const HttpError = require('../utils/http-error');

const STORAGE_DIR = path.resolve(__dirname, '../storage');
fs.mkdirSync(STORAGE_DIR, { recursive: true });

class ActivateController {
    async activate(req, res) {
        const { name, avatar } = req.body;

        const base64 = avatar.slice(avatar.indexOf(',') + 1);
        const buffer = Buffer.from(base64, 'base64');
        if (buffer.length === 0) {
            throw new HttpError(400, 'Avatar image is empty');
        }
        if (buffer.length > config.avatarMaxBytes) {
            throw new HttpError(413, 'Avatar must be 2 MB or smaller');
        }

        // Decoding with Jimp proves the bytes are really an image, whatever the
        // data-URL prefix claimed, and re-encoding strips any embedded payload.
        let image;
        try {
            image = await Jimp.read(buffer);
        } catch {
            throw new HttpError(400, 'Could not read that image');
        }

        const fileName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.png`;
        await image.cover(150, 150).writeAsync(path.join(STORAGE_DIR, fileName));

        const user = await userService.findById(req.user._id);
        if (!user) {
            throw new HttpError(404, 'User not found');
        }
        user.activated = true;
        user.name = name;
        user.avatar = `/storage/${fileName}`;
        await user.save();

        res.json({ user: new UserDto(user), auth: true });
    }
}

module.exports = new ActivateController();
