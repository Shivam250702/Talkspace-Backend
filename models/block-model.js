const mongoose = require('mongoose');

const Schema = mongoose.Schema;

// A block across the whole app: the blocker no longer sees the blocked person's
// rooms or messages, and the blocked person cannot join the blocker's rooms.
const blockSchema = new Schema(
    {
        blocker: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        blocked: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    },
    { timestamps: true }
);

blockSchema.index({ blocker: 1, blocked: 1 }, { unique: true });
blockSchema.index({ blocked: 1 });

module.exports = mongoose.model('Block', blockSchema, 'blocks');
