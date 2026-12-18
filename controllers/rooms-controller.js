const mongoose = require('mongoose');
const RoomDto = require('../dtos/room-dto');
const roomService = require('../services/room-service');
const socialService = require('../services/social-service');
const { notify } = require('../services/notify-service');
const presence = require('../socket/presence');
const hub = require('../socket/hub');
const HttpError = require('../utils/http-error');

function assertRoomId(roomId) {
    if (!mongoose.isValidObjectId(roomId)) {
        throw new HttpError(404, 'Room not found');
    }
}

const idOf = (v) => String(v?._id || v);

function isOwner(room, userId) {
    return idOf(room.ownerId) === String(userId);
}

function roomUrl(room) {
    return `/room/${room._id}${room.roomType === 'private' && room.inviteCode ? `?code=${room.inviteCode}` : ''}`;
}

// Followers hear about public rooms going live; subscribers hear about the one they asked for.
async function announceLive(room, { ownerName, subscribers = [] }) {
    const followers = room.roomType === 'private' ? [] : await socialService.followerIds(idOf(room.ownerId));
    const recipients = [...new Set([...followers, ...subscribers.map(String)])].filter((id) => id !== idOf(room.ownerId));
    await notify(recipients, {
        kind: 'room-live',
        title: `${ownerName || 'Someone'} is live`,
        body: room.topic,
        url: room.roomType === 'private' ? `/room/${room._id}` : roomUrl(room),
        roomId: String(room._id),
    });
}

async function loadRoom(roomId, opts) {
    assertRoomId(roomId);
    const room = await roomService.getRoom(roomId, opts);
    if (!room) throw new HttpError(404, 'Room not found');
    return room;
}

class RoomsController {
    async create(req, res) {
        const { topic, roomType, description = '', scheduledFor } = req.body;
        const room = await roomService.create({ topic, roomType, description, scheduledFor, ownerId: req.user._id });
        const populated = await roomService.getRoom(room._id, { withInviteCode: true });
        if (room.status === 'live') {
            // A room nobody joins should not sit in the list forever.
            hub.scheduleEmptyCheck(String(room._id));
            announceLive(populated, { ownerName: populated.ownerId?.name });
        }
        res.status(201).json(new RoomDto(populated, { includeInviteCode: true, viewerId: req.user._id }));
    }

    async index(req, res) {
        const { q } = req.validatedQuery || {};
        const me = String(req.user._id);
        const [hidden, followingIds] = await Promise.all([socialService.hiddenIds(me), socialService.followingIds(me)]);
        const rooms = await roomService.listLive({ q, excludeOwners: [...hidden] });
        const dtos = rooms.map(
            (room) => new RoomDto(room, { totalPeople: presence.count(String(room._id)), followingIds })
        );
        // Rooms with people you follow come first; otherwise newest first (as fetched).
        dtos.sort((a, b) => Number(b.fromFollowing) - Number(a.fromFollowing));
        res.json(dtos);
    }

    async upcoming(req, res) {
        const me = String(req.user._id);
        const [hidden, followingIds] = await Promise.all([socialService.hiddenIds(me), socialService.followingIds(me)]);
        const rooms = await roomService.listUpcoming({ viewerId: me, excludeOwners: [...hidden] });
        res.json(rooms.map((room) => new RoomDto(room, { viewerId: me, followingIds, includeInviteCode: isOwner(room, me) })));
    }

    async show(req, res) {
        const { roomId } = req.params;
        const room = await loadRoom(roomId, { withInviteCode: true });
        if (room.status === 'ended') throw new HttpError(410, 'This room has ended');

        const me = String(req.user._id);
        const owner = isOwner(room, me);
        if (room.blocked.some((id) => String(id) === me)) {
            throw new HttpError(403, 'You were removed from this room');
        }
        if (!owner && (await socialService.hasBlocked(idOf(room.ownerId), me))) {
            throw new HttpError(403, 'You cannot join this room');
        }
        if (room.roomType === 'private' && !owner && req.query.code !== room.inviteCode) {
            throw new HttpError(403, 'This is a private room. You need an invite link.');
        }

        res.json(new RoomDto(room, { totalPeople: presence.count(roomId), includeInviteCode: owner, viewerId: me }));
    }

    async resolveInvite(req, res) {
        const room = await roomService.findByInviteCode(String(req.params.code || ''));
        if (!room) throw new HttpError(404, 'That invite code is not valid or the room has ended');
        res.json({ id: String(room._id), code: room.inviteCode });
    }

    async subscribe(req, res) {
        const room = await loadRoom(req.params.roomId, { withInviteCode: true });
        if (room.status !== 'scheduled') throw new HttpError(409, 'This room is not scheduled');
        if (room.roomType === 'private' && !isOwner(room, req.user._id) && req.query.code !== room.inviteCode) {
            throw new HttpError(403, 'This is a private room. You need an invite link.');
        }
        const updated = await roomService.subscribe(room._id, req.user._id);
        res.json({ ok: true, subscribed: true, subscriberCount: updated ? updated.subscribers.length : 0 });
    }

    async unsubscribe(req, res) {
        const room = await loadRoom(req.params.roomId);
        const updated = await roomService.unsubscribe(room._id, req.user._id);
        res.json({ ok: true, subscribed: false, subscriberCount: updated ? updated.subscribers.length : 0 });
    }

    async start(req, res) {
        const room = await loadRoom(req.params.roomId, { withInviteCode: true });
        if (!isOwner(room, req.user._id)) throw new HttpError(403, 'Only the host can start this room');
        const started = await roomService.start(room._id);
        if (!started) throw new HttpError(409, room.status === 'live' ? 'This room has already started' : 'This room has ended');
        hub.scheduleEmptyCheck(String(room._id));
        const populated = await roomService.getRoom(room._id, { withInviteCode: true });
        announceLive(populated, { ownerName: populated.ownerId?.name, subscribers: started.subscribers });
        res.json(new RoomDto(populated, { includeInviteCode: true, viewerId: req.user._id }));
    }

    async end(req, res) {
        const room = await loadRoom(req.params.roomId);
        if (!isOwner(room, req.user._id)) throw new HttpError(403, 'Only the host can end this room');
        await hub.endRoom(req.params.roomId);
        res.json({ ok: true });
    }
}

module.exports = new RoomsController();
