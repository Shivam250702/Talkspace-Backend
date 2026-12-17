const mongoose = require('mongoose');
const RoomDto = require('../dtos/room-dto');
const roomService = require('../services/room-service');
const presence = require('../socket/presence');
const hub = require('../socket/hub');
const HttpError = require('../utils/http-error');

function assertRoomId(roomId) {
    if (!mongoose.isValidObjectId(roomId)) {
        throw new HttpError(404, 'Room not found');
    }
}

function isOwner(room, userId) {
    return String(room.ownerId?._id || room.ownerId) === String(userId);
}

class RoomsController {
    async create(req, res) {
        const { topic, roomType } = req.body;
        const room = await roomService.create({ topic, roomType, ownerId: req.user._id });
        // A room nobody joins should not sit in the list forever.
        hub.scheduleEmptyCheck(String(room._id));
        const populated = await roomService.getRoom(room._id, { withInviteCode: true });
        res.status(201).json(new RoomDto(populated, { includeInviteCode: true }));
    }

    async index(req, res) {
        const { q } = req.validatedQuery || {};
        const rooms = await roomService.listLive({ q });
        res.json(rooms.map((room) => new RoomDto(room, { totalPeople: presence.count(String(room._id)) })));
    }

    async show(req, res) {
        const { roomId } = req.params;
        assertRoomId(roomId);
        const room = await roomService.getRoom(roomId, { withInviteCode: true });
        if (!room) throw new HttpError(404, 'Room not found');
        if (room.status !== 'live') throw new HttpError(410, 'This room has ended');

        const owner = isOwner(room, req.user._id);
        if (room.blocked.some((id) => String(id) === String(req.user._id))) {
            throw new HttpError(403, 'You were removed from this room');
        }
        if (room.roomType === 'private' && !owner && req.query.code !== room.inviteCode) {
            throw new HttpError(403, 'This is a private room. You need an invite link.');
        }

        res.json(new RoomDto(room, { totalPeople: presence.count(roomId), includeInviteCode: owner }));
    }

    async resolveInvite(req, res) {
        const room = await roomService.findByInviteCode(String(req.params.code || ''));
        if (!room) throw new HttpError(404, 'That invite code is not valid or the room has ended');
        res.json({ id: String(room._id), code: room.inviteCode });
    }

    async end(req, res) {
        const { roomId } = req.params;
        assertRoomId(roomId);
        const room = await roomService.getRoom(roomId);
        if (!room) throw new HttpError(404, 'Room not found');
        if (!isOwner(room, req.user._id)) throw new HttpError(403, 'Only the host can end this room');
        await hub.endRoom(roomId);
        res.json({ ok: true });
    }
}

module.exports = new RoomsController();
