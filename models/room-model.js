const mongoose = require('mongoose');

const Schema = mongoose.Schema;

const ROOM_TYPES = ['open', 'social', 'private'];
const ROOM_STATUSES = ['scheduled', 'live', 'ended'];
const MAX_LINKS = 3;

const roomSchema = new Schema(
    {
        topic: { type: String, required: true, trim: true, maxlength: 100 },
        description: { type: String, trim: true, maxlength: 300, default: '' },
        roomType: { type: String, required: true, enum: ROOM_TYPES },
        ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        speakers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
        // People the host made co-hosts; they keep the role if they rejoin.
        cohosts: [{ type: Schema.Types.ObjectId, ref: 'User' }],
        // Links the host or a co-host pinned for everyone in the room.
        links: [
            {
                title: { type: String, trim: true, maxlength: 60, required: true },
                url: { type: String, trim: true, maxlength: 500, required: true },
            },
        ],
        // Scheduled rooms: when it should start, and who asked to be told.
        scheduledFor: { type: Date },
        subscribers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
        startedAt: { type: Date },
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
roomSchema.index({ status: 1, scheduledFor: 1 });

const RoomModel = mongoose.model('Room', roomSchema, 'rooms');
RoomModel.ROOM_TYPES = ROOM_TYPES;
RoomModel.MAX_LINKS = MAX_LINKS;

module.exports = RoomModel;
