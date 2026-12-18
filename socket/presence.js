// In-memory record of who is in which room right now.
// Single-process only: running several API instances needs this moved to Redis.

const CHAT_HISTORY = 50;
const rooms = new Map(); // roomId -> { participants: Map<userId, participant>, chat: [], timer }

function room(roomId, create = false) {
    let r = rooms.get(roomId);
    if (!r && create) {
        r = { participants: new Map(), chat: [], timer: null };
        rooms.set(roomId, r);
    }
    return r;
}

function publicView(p) {
    return {
        id: p.user.id,
        name: p.user.name,
        avatar: p.user.avatar,
        role: p.role,
        muted: p.muted,
        handRaised: p.handRaised,
        // When the hand went up, so the host sees hands in the order they were raised.
        handRaisedAt: p.handRaisedAt || null,
    };
}

module.exports = {
    publicView,

    add(roomId, participant) {
        const r = room(roomId, true);
        if (r.timer) {
            clearTimeout(r.timer);
            r.timer = null;
        }
        r.participants.set(participant.user.id, participant);
        return participant;
    },

    get(roomId, userId) {
        return room(roomId)?.participants.get(userId) || null;
    },

    // Removes the participant only if it still belongs to this socket, so a stale
    // tab closing does not kick the user's newer session.
    remove(roomId, userId, socketId) {
        const r = room(roomId);
        const p = r?.participants.get(userId);
        if (!p || p.socketId !== socketId) return null;
        r.participants.delete(userId);
        return p;
    },

    list(roomId) {
        return Array.from(room(roomId)?.participants.values() || []);
    },

    count(roomId) {
        return room(roomId)?.participants.size || 0;
    },

    pushChat(roomId, message) {
        const r = room(roomId, true);
        r.chat.push(message);
        if (r.chat.length > CHAT_HISTORY) r.chat.shift();
    },

    chat(roomId) {
        return room(roomId)?.chat.slice() || [];
    },

    setTimer(roomId, timer) {
        const r = room(roomId, true);
        if (r.timer) clearTimeout(r.timer);
        r.timer = timer;
    },

    deleteRoom(roomId) {
        const r = room(roomId);
        if (r?.timer) clearTimeout(r.timer);
        rooms.delete(roomId);
    },

    // Test helper.
    _reset() {
        for (const r of rooms.values()) if (r.timer) clearTimeout(r.timer);
        rooms.clear();
    },
};
