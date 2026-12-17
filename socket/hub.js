// Lets HTTP controllers reach the Socket.IO server without a circular import.
const ACTIONS = require('../actions');
const config = require('../config');
const presence = require('./presence');
const roomService = require('../services/room-service');
const logger = require('../utils/logger');

let io = null;

async function endRoom(roomId) {
    await roomService.endRoom(roomId);
    if (io) {
        io.to(roomId).emit(ACTIONS.ROOM_ENDED, { roomId });
        const sockets = await io.in(roomId).fetchSockets();
        for (const s of sockets) {
            s.leave(roomId);
            s.data.roomId = null;
        }
    }
    presence.deleteRoom(roomId);
}

// Ends a room that is still empty after the grace period.
function scheduleEmptyCheck(roomId) {
    const timer = setTimeout(async () => {
        if (presence.count(roomId) === 0) {
            try {
                await endRoom(roomId);
                logger.info({ roomId }, 'Ended empty room');
            } catch (err) {
                logger.error({ err, roomId }, 'Failed to end empty room');
            }
        }
    }, config.emptyRoomGraceMs);
    timer.unref?.();
    presence.setTimer(roomId, timer);
}

module.exports = {
    setIo(server) {
        io = server;
    },
    getIo() {
        return io;
    },
    endRoom,
    scheduleEmptyCheck,
};
