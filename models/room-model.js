const mongoose = require('mongoose');

const Schema = mongoose.Schema;

const ROOM_TYPES = ['open', 'social', 'private'];
const ROOM_STATUSES = ['live', 'ended'];

const roomSchema = new Schema(
    {
        topic: { type: String, required: true, trim: true, maxlength: 100 },
        roomType: { type: String, required: true, enum: ROOM_TYPES },
        ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        speakers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
        // Users the host removed; they cannot rejoin this room.
        blocked: [{ type: Schema.Types.ObjectId, ref: 'User' }],
        status: { type: String, enum: ROOM_STATUSES, default: 'live', index: true },
        endedAt: { type: Date },
        // Only private rooms have one; never returned unless asked for.
        inviteCode: { type: String, select: false, index: { unique: true, sparse: true } },
    },
    {
        timestamps: true,
    }
);

roomSchema.index({ status: 1, roomType: 1, createdAt: -1 });

const RoomModel = mongoose.model('Room', roomSchema, 'rooms');
RoomModel.ROOM_TYPES = ROOM_TYPES;

module.exports = RoomModel;
