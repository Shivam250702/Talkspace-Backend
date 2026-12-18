const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Jimp = require('jimp');
const config = require('../config');
const HttpError = require('../utils/http-error');

const STORAGE_DIR = path.resolve(__dirname, '../storage');
fs.mkdirSync(STORAGE_DIR, { recursive: true });

/**
 * Turns an uploaded data URL into a 150x150 PNG in storage/ and returns its
 * public path. Decoding with Jimp proves the bytes are really an image, whatever
 * the data-URL prefix claimed, and re-encoding strips any embedded payload.
 */
async function saveAvatar(dataUrl) {
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0) {
        throw new HttpError(400, 'Avatar image is empty');
    }
    if (buffer.length > config.avatarMaxBytes) {
        throw new HttpError(413, 'Avatar must be 2 MB or smaller');
    }

    let image;
    try {
        image = await Jimp.read(buffer);
    } catch {
        throw new HttpError(400, 'Could not read that image');
    }

    const fileName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.png`;
    await image.cover(150, 150).writeAsync(path.join(STORAGE_DIR, fileName));
    return `/storage/${fileName}`;
}

module.exports = { saveAvatar };
