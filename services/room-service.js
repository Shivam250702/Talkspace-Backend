const crypto = require('crypto');
const RoomModel = require('../models/room-model');

function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class RoomService {
    create({ topic, roomType, ownerId }) {
        return RoomModel.create({
            topic,
            roomType,
            ownerId,
            speakers: [ownerId],
            inviteCode: roomType === 'private' ? crypto.randomBytes(6).toString('base64url') : undefined,
        });
    }

    // Live rooms that are listed publicly (private rooms are reached by invite only).
    listLive({ q } = {}) {
        const filter = { status: 'live', roomType: { $in: ['open', 'social'] } };
        if (q) {
            filter.topic = { $regex: escapeRegex(q), $options: 'i' };
        }
        return RoomModel.find(filter)
            .sort({ createdAt: -1 })
            .limit(50)
            .populate('speakers', 'name avatar')
            .exec();
    }

    getRoom(roomId, { withInviteCode = false } = {}) {
        const query = RoomModel.findById(roomId).populate('speakers', 'name avatar');
        return withInviteCode ? query.select('+inviteCode') : query;
    }

    findByInviteCode(code) {
        return RoomModel.findOne({ inviteCode: code, status: 'live' }).select('+inviteCode');
    }

    async endRoom(roomId) {
        return RoomModel.findOneAndUpdate(
            { _id: roomId, status: 'live' },
            { status: 'ended', endedAt: new Date() },
            { new: true }
        );
    }

    addSpeaker(roomId, userId) {
        return RoomModel.updateOne({ _id: roomId }, { $addToSet: { speakers: userId } });
    }

    removeSpeaker(roomId, userId) {
        return RoomModel.updateOne({ _id: roomId }, { $pull: { speakers: userId } });
    }

    block(roomId, userId) {
        return RoomModel.updateOne(
            { _id: roomId },
            { $addToSet: { blocked: userId }, $pull: { speakers: userId } }
        );
    }
}

module.exports = new RoomService();
