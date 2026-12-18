const mongoose = require('mongoose');
const config = require('../config');

const Schema = mongoose.Schema;

const userSchema = new Schema(
    {
        phone: { type: String, trim: true },
        email: { type: String, trim: true, lowercase: true },
        name: { type: String, trim: true, maxlength: 50 },
        avatar: {
            type: String,
            get: (avatar) => {
                if (!avatar) return avatar;
                if (/^https?:\/\//.test(avatar)) return avatar;
                return `${config.baseUrl}${avatar}`;
            },
        },
        bio: { type: String, trim: true, maxlength: 160, default: '' },
        activated: { type: Boolean, default: false },
    },
    {
        timestamps: true,
        toJSON: { getters: true },
    }
);

// A user signs in with a phone number or an email, and each is unique when present.
userSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });

module.exports = mongoose.model('User', userSchema, 'users');
