const mongoose = require('mongoose');

const Schema = mongoose.Schema;

// One row per "follower follows following".
const followSchema = new Schema(
    {
        follower: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        following: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    },
    { timestamps: true }
);

followSchema.index({ follower: 1, following: 1 }, { unique: true });
followSchema.index({ following: 1, createdAt: -1 });

module.exports = mongoose.model('Follow', followSchema, 'follows');
