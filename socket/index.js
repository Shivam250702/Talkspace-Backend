const crypto = require('crypto');
const mongoose = require('mongoose');
const cookie = require('cookie');
const { Server } = require('socket.io');
const ACTIONS = require('../actions');
const { REACTIONS } = require('../actions');
const config = require('../config');
const presence = require('./presence');
const hub = require('./hub');
const tokenService = require('../services/token-service');
const userService = require('../services/user-service');
const roomService = require('../services/room-service');
const socialService = require('../services/social-service');
const notifyService = require('../services/notify-service');
const schemas = require('../validators');
const UserDto = require('../dtos/user-dto');
const logger = require('../utils/logger');

const noop = () => {};
const idOf = (v) => String(v?._id || v);

// Roles that sit on stage and can talk.
const STAGE_ROLES = ['host', 'cohost', 'speaker'];
// Roles that can moderate other people.
const MOD_ROLES = ['host', 'cohost'];

// Allows `limit` events per `windowMs` per socket for one event kind.
function throttle(socket, key, limit, windowMs) {
    const now = Date.now();
    socket.data.buckets ??= {};
    const bucket = (socket.data.buckets[key] ??= []);
    while (bucket.length && now - bucket[0] > windowMs) bucket.shift();
    if (bucket.length >= limit) return false;
    bucket.push(now);
    return true;
}

function initSocket(httpServer) {
    const io = new Server(httpServer, {
        cors: { origin: config.clientOrigins, credentials: true },
        maxHttpBufferSize: 1e5,
    });
    hub.setIo(io);
    notifyService.setIo(io);

    // Every connection must carry a valid access-token cookie. The user identity
    // comes from the token, never from what the client sends.
    io.use(async (socket, next) => {
        try {
            const cookies = cookie.parse(socket.handshake.headers.cookie || '');
            if (!cookies.accessToken) return next(new Error('unauthorized'));
            const data = tokenService.verifyAccessToken(cookies.accessToken);
            const user = await userService.findById(data._id);
            if (!user || !user.activated) return next(new Error('unauthorized'));
            socket.data.user = UserDto.public(user);
            return next();
        } catch {
            return next(new Error('unauthorized'));
        }
    });

    io.on('connection', (socket) => {
        const me = socket.data.user;
        // A personal channel for notices ("someone you follow is live") to every tab.
        socket.join(`user:${me.id}`);

        const myParticipant = () => (socket.data.roomId ? presence.get(socket.data.roomId, me.id) : null);
        const broadcastUpdate = (roomId, p) =>
            io.to(roomId).emit(ACTIONS.PARTICIPANT_UPDATED, { participant: presence.publicView(p) });

        function leaveRoom(s = socket) {
            const roomId = s.data.roomId;
            if (!roomId) return;
            const user = s.data.user;
            const removed = presence.remove(roomId, user.id, s.id);
            s.leave(roomId);
            s.data.roomId = null;
            io.to(roomId).emit(ACTIONS.REMOVE_PEER, { peerId: s.id, userId: user.id });
            if (removed && presence.count(roomId) === 0) {
                hub.scheduleEmptyCheck(roomId);
            }
        }

        socket.on(ACTIONS.JOIN, async (payload = {}, ack = noop) => {
            if (typeof ack !== 'function') ack = noop;
            try {
                const { roomId, code } = payload;
                if (!mongoose.isValidObjectId(roomId)) return ack({ ok: false, error: 'Room not found' });

                const room = await roomService.getRoom(roomId, { withInviteCode: true });
                if (!room) return ack({ ok: false, error: 'Room not found' });
                if (room.status === 'scheduled') return ack({ ok: false, error: 'This room has not started yet' });
                if (room.status !== 'live') return ack({ ok: false, error: 'This room has ended' });
                if (room.blocked.some((id) => String(id) === me.id)) {
                    return ack({ ok: false, error: 'You were removed from this room' });
                }
                const ownerId = idOf(room.ownerId);
                const isOwner = ownerId === me.id;
                if (!isOwner && (await socialService.hasBlocked(ownerId, me.id))) {
                    return ack({ ok: false, error: 'You cannot join this room' });
                }
                if (room.roomType === 'private' && !isOwner && code !== room.inviteCode) {
                    return ack({ ok: false, error: 'This is a private room. You need an invite link.' });
                }

                if (socket.data.roomId) leaveRoom();

                // The same account opening the room in a second tab replaces the first.
                const existing = presence.get(roomId, me.id);
                if (existing && existing.socketId !== socket.id) {
                    const old = io.sockets.sockets.get(existing.socketId);
                    if (old) {
                        old.emit(ACTIONS.SESSION_REPLACED);
                        leaveRoom(old);
                    } else {
                        presence.remove(roomId, me.id, existing.socketId);
                    }
                }

                const isSpeaker = room.speakers.some((s) => idOf(s) === me.id);
                const isCohost = (room.cohosts || []).some((c) => idOf(c) === me.id);
                const role = isOwner
                    ? 'host'
                    : isCohost
                      ? 'cohost'
                      : room.roomType === 'social' || isSpeaker
                        ? 'speaker'
                        : 'listener';
                const participant = presence.add(roomId, {
                    user: me,
                    socketId: socket.id,
                    role,
                    muted: true,
                    handRaised: false,
                    handRaisedAt: null,
                });

                // WebRTC mesh: every existing member and the newcomer get a peer
                // entry for each other. The newcomer creates the offers.
                for (const other of presence.list(roomId)) {
                    if (other.socketId === socket.id) continue;
                    io.to(other.socketId).emit(ACTIONS.ADD_PEER, { peerId: socket.id, createOffer: false, user: me });
                    socket.emit(ACTIONS.ADD_PEER, { peerId: other.socketId, createOffer: true, user: other.user });
                }

                socket.join(roomId);
                socket.data.roomId = roomId;
                socket.to(roomId).emit(ACTIONS.PARTICIPANT_JOINED, { participant: presence.publicView(participant) });

                return ack({
                    ok: true,
                    you: presence.publicView(participant),
                    participants: presence.list(roomId).map(presence.publicView),
                    chat: presence.chat(roomId),
                });
            } catch (err) {
                logger.error({ err }, 'join failed');
                return ack({ ok: false, error: 'Could not join the room' });
            }
        });

        socket.on(ACTIONS.LEAVE, () => leaveRoom());
        socket.on('disconnecting', () => leaveRoom());

        // Signalling is only relayed between sockets that share a room.
        const relay = (event, outEvent, field) => {
            socket.on(event, (payload = {}) => {
                const target = io.sockets.sockets.get(payload.peerId);
                if (!target || !socket.data.roomId || target.data.roomId !== socket.data.roomId) return;
                target.emit(outEvent, { peerId: socket.id, [field]: payload[field] });
            });
        };
        relay(ACTIONS.RELAY_ICE, ACTIONS.ICE_CANDIDATE, 'icecandidate');
        relay(ACTIONS.RELAY_SDP, ACTIONS.SESSION_DESCRIPTION, 'sessionDescription');

        // Self mute/unmute. Listeners have no microphone to unmute.
        const setMuted = (muted) => {
            const p = myParticipant();
            if (!p) return;
            if (!muted && !STAGE_ROLES.includes(p.role)) return;
            p.muted = muted;
            broadcastUpdate(socket.data.roomId, p);
        };
        socket.on(ACTIONS.MUTE, () => setMuted(true));
        socket.on(ACTIONS.UNMUTE, () => setMuted(false));

        socket.on(ACTIONS.RAISE_HAND, () => {
            const p = myParticipant();
            if (!p || p.role !== 'listener' || p.handRaised) return;
            if (!throttle(socket, 'hand', 5, 30000)) return;
            p.handRaised = true;
            p.handRaisedAt = Date.now();
            broadcastUpdate(socket.data.roomId, p);
        });
        socket.on(ACTIONS.LOWER_HAND, () => {
            const p = myParticipant();
            if (!p || !p.handRaised) return;
            p.handRaised = false;
            p.handRaisedAt = null;
            broadcastUpdate(socket.data.roomId, p);
        });

        /**
         * Moderation actions. The host can do everything; a co-host can act on
         * speakers and listeners but not on the host or other co-hosts, and cannot
         * do host-only actions (co-host changes, ending the room).
         */
        const modAction = (event, handler, { hostOnly = false } = {}) => {
            socket.on(event, async (payload = {}, ack = noop) => {
                if (typeof ack !== 'function') ack = noop;
                const actor = myParticipant();
                if (!actor || !MOD_ROLES.includes(actor.role) || (hostOnly && actor.role !== 'host')) {
                    return ack({ ok: false, error: hostOnly ? 'Only the host can do that' : 'Only the host or a co-host can do that' });
                }
                const roomId = socket.data.roomId;
                const target = payload.userId ? presence.get(roomId, String(payload.userId)) : null;
                if (target && target.user.id === me.id) return ack({ ok: false, error: 'You cannot do that to yourself' });
                if (target && actor.role === 'cohost' && MOD_ROLES.includes(target.role)) {
                    return ack({ ok: false, error: 'Co-hosts cannot do that to the host or another co-host' });
                }
                try {
                    await handler({ roomId, target, payload });
                    return ack({ ok: true });
                } catch (err) {
                    return ack({ ok: false, error: err.message || 'Failed' });
                }
            });
        };
        const hostAction = (event, handler) => modAction(event, handler, { hostOnly: true });

        modAction(ACTIONS.PROMOTE, async ({ roomId, target }) => {
            if (!target) throw new Error('That person is not in the room');
            if (target.role !== 'listener') return;
            target.role = 'speaker';
            target.handRaised = false;
            target.handRaisedAt = null;
            target.muted = true;
            await roomService.addSpeaker(roomId, target.user.id);
            broadcastUpdate(roomId, target);
        });

        modAction(ACTIONS.DEMOTE, async ({ roomId, target }) => {
            if (!target) throw new Error('That person is not in the room');
            if (target.role !== 'speaker' && target.role !== 'cohost') return;
            target.role = 'listener';
            target.muted = true;
            await roomService.removeSpeaker(roomId, target.user.id);
            broadcastUpdate(roomId, target);
        });

        modAction(ACTIONS.HOST_MUTE, async ({ roomId, target }) => {
            if (!target) throw new Error('That person is not in the room');
            if (target.role === 'host') throw new Error('You cannot mute the host');
            if (target.muted) return;
            target.muted = true;
            broadcastUpdate(roomId, target);
        });

        modAction(ACTIONS.KICK, async ({ roomId, target }) => {
            if (!target) throw new Error('That person is not in the room');
            if (target.role === 'host') throw new Error('You cannot remove the host');
            await roomService.block(roomId, target.user.id);
            const targetSocket = io.sockets.sockets.get(target.socketId);
            if (targetSocket) {
                targetSocket.emit(ACTIONS.KICKED, { roomId });
                leaveRoom(targetSocket);
            } else {
                presence.remove(roomId, target.user.id, target.socketId);
            }
        });

        hostAction(ACTIONS.END_ROOM, async ({ roomId }) => {
            await hub.endRoom(roomId);
        });

        hostAction(ACTIONS.MAKE_COHOST, async ({ roomId, target }) => {
            if (!target) throw new Error('That person is not in the room');
            if (target.role === 'cohost') return;
            if (target.role === 'listener') target.muted = true;
            target.role = 'cohost';
            target.handRaised = false;
            target.handRaisedAt = null;
            await roomService.addCohost(roomId, target.user.id);
            broadcastUpdate(roomId, target);
        });

        hostAction(ACTIONS.REMOVE_COHOST, async ({ roomId, target }) => {
            if (!target) throw new Error('That person is not in the room');
            if (target.role !== 'cohost') return;
            target.role = 'speaker';
            await roomService.removeCohost(roomId, target.user.id);
            broadcastUpdate(roomId, target);
        });

        const broadcastLinks = (roomId, room) =>
            io.to(roomId).emit(ACTIONS.ROOM_UPDATED, {
                links: room.links.map((l) => ({ id: String(l._id), title: l.title, url: l.url })),
            });

        modAction(ACTIONS.PIN_LINK, async ({ roomId, payload }) => {
            const parsed = schemas.link.safeParse({ title: payload.title, url: payload.url });
            if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || 'Invalid link');
            const room = await roomService.addLink(roomId, parsed.data);
            if (!room) throw new Error('You can pin up to 3 links. Unpin one first.');
            broadcastLinks(roomId, room);
        });

        modAction(ACTIONS.UNPIN_LINK, async ({ roomId, payload }) => {
            if (!mongoose.isValidObjectId(payload.linkId)) throw new Error('Link not found');
            const room = await roomService.removeLink(roomId, payload.linkId);
            if (room) broadcastLinks(roomId, room);
        });

        socket.on(ACTIONS.CHAT_SEND, (payload = {}, ack = noop) => {
            if (typeof ack !== 'function') ack = noop;
            const roomId = socket.data.roomId;
            if (!roomId) return ack({ ok: false, error: 'Not in a room' });
            const text = typeof payload.text === 'string' ? payload.text.trim() : '';
            if (!text || text.length > 500) return ack({ ok: false, error: 'Messages must be 1-500 characters' });
            if (!throttle(socket, 'chat', 5, 5000)) return ack({ ok: false, error: 'You are sending messages too fast' });
            const message = { id: crypto.randomUUID(), user: me, text, at: Date.now() };
            presence.pushChat(roomId, message);
            io.to(roomId).emit(ACTIONS.CHAT_MESSAGE, message);
            return ack({ ok: true });
        });

        socket.on(ACTIONS.REACTION_SEND, (payload = {}) => {
            const roomId = socket.data.roomId;
            if (!roomId || !REACTIONS.includes(payload.emoji)) return;
            if (!throttle(socket, 'reaction', 3, 2000)) return;
            io.to(roomId).emit(ACTIONS.REACTION, { userId: me.id, emoji: payload.emoji, id: crypto.randomUUID() });
        });
    });

    return io;
}

module.exports = initSocket;
