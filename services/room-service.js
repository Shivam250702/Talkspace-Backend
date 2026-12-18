const crypto = require('crypto');
const RoomModel = require('../models/room-model');

function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const PUBLIC_TYPES = ['open', 'social'];
// A scheduled room the host never started drops off "Upcoming" this long after its time.
const UPCOMING_GRACE_MS = 2 * 60 * 60 * 1000;

class RoomService {
    create({ topic, roomType, ownerId, description = '', scheduledFor = null }) {
        const scheduled = Boolean(scheduledFor);
        return RoomModel.create({
            topic,
            description,
            roomType,
            ownerId,
            speakers: [ownerId],
            status: scheduled ? 'scheduled' : 'live',
            scheduledFor: scheduled ? scheduledFor : undefined,
            startedAt: scheduled ? undefined : new Date(),
            inviteCode: roomType === 'private' ? crypto.randomBytes(6).toString('base64url') : undefined,
        });
    }

    // Live rooms that are listed publicly (private rooms are reached by invite only).
    listLive({ q, excludeOwners = [] } = {}) {
        const filter = { status: 'live', roomType: { $in: PUBLIC_TYPES } };
        if (q) {
            filter.topic = { $regex: escapeRegex(q), $options: 'i' };
        }
        if (excludeOwners.length) {
            filter.ownerId = { $nin: excludeOwners };
        }
        return RoomModel.find(filter)
            .sort({ createdAt: -1 })
            .limit(50)
            .populate('speakers', 'name avatar')
            .populate('ownerId', 'name avatar')
            .exec();
    }

    // Scheduled public rooms, soonest first, plus the viewer's own private ones.
    listUpcoming({ viewerId, excludeOwners = [] }) {
        const filter = {
            status: 'scheduled',
            scheduledFor: { $gte: new Date(Date.now() - UPCOMING_GRACE_MS) },
            $or: [{ roomType: { $in: PUBLIC_TYPES } }, { ownerId: viewerId }],
        };
        if (excludeOwners.length) {
            filter.ownerId = { $nin: excludeOwners };
        }
        return RoomModel.find(filter)
            .sort({ scheduledFor: 1 })
            .limit(50)
            .populate('ownerId', 'name avatar')
            .exec();
    }

    // Live public rooms where this user is host or on stage.
    listLiveFor(userId) {
        return RoomModel.find({ status: 'live', roomType: { $in: PUBLIC_TYPES }, speakers: userId })
            .sort({ createdAt: -1 })
            .limit(10)
            .populate('speakers', 'name avatar')
            .exec();
    }

    getRoom(roomId, { withInviteCode = false } = {}) {
        const query = RoomModel.findById(roomId).populate('speakers', 'name avatar').populate('ownerId', 'name avatar');
        return withInviteCode ? query.select('+inviteCode') : query;
    }

    findByInviteCode(code) {
        return RoomModel.findOne({ inviteCode: code, status: { $in: ['live', 'scheduled'] } }).select('+inviteCode');
    }

    // Moves a scheduled room to live. Returns null if it was not scheduled.
    start(roomId) {
        return RoomModel.findOneAndUpdate(
            { _id: roomId, status: 'scheduled' },
            { status: 'live', startedAt: new Date() },
            { new: true }
        );
    }

    async endRoom(roomId) {
        return RoomModel.findOneAndUpdate(
            { _id: roomId, status: { $in: ['live', 'scheduled'] } },
            { status: 'ended', endedAt: new Date() },
            { new: true }
        );
    }

    subscribe(roomId, userId) {
        return RoomModel.findOneAndUpdate(
            { _id: roomId, status: 'scheduled' },
            { $addToSet: { subscribers: userId } },
            { new: true }
        );
    }

    unsubscribe(roomId, userId) {
        return RoomModel.findOneAndUpdate({ _id: roomId }, { $pull: { subscribers: userId } }, { new: true });
    }

    addSpeaker(roomId, userId) {
        return RoomModel.updateOne({ _id: roomId }, { $addToSet: { speakers: userId } });
    }

    removeSpeaker(roomId, userId) {
        return RoomModel.updateOne({ _id: roomId }, { $pull: { speakers: userId, cohosts: userId } });
    }

    addCohost(roomId, userId) {
        return RoomModel.updateOne({ _id: roomId }, { $addToSet: { cohosts: userId, speakers: userId } });
    }

    removeCohost(roomId, userId) {
        return RoomModel.updateOne({ _id: roomId }, { $pull: { cohosts: userId } });
    }

    block(roomId, userId) {
        return RoomModel.updateOne(
            { _id: roomId },
            { $addToSet: { blocked: userId }, $pull: { speakers: userId, cohosts: userId } }
        );
    }

    // Adds a pinned link if there is room for one. Returns the updated room or null.
    addLink(roomId, link) {
        return RoomModel.findOneAndUpdate(
            { _id: roomId, [`links.${RoomModel.MAX_LINKS - 1}`]: { $exists: false } },
            { $push: { links: link } },
            { new: true }
        );
    }

    removeLink(roomId, linkId) {
        return RoomModel.findOneAndUpdate({ _id: roomId }, { $pull: { links: { _id: linkId } } }, { new: true });
    }
}

module.exports = new RoomService();
