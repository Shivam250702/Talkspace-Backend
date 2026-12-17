// Socket event names. Keep this file identical to src/actions.js in the frontend.
const ACTIONS = {
    // client -> server
    JOIN: 'join',
    LEAVE: 'leave',
    RELAY_ICE: 'relay-ice',
    RELAY_SDP: 'relay-sdp',
    MUTE: 'mute',
    UNMUTE: 'unmute',
    RAISE_HAND: 'raise-hand',
    LOWER_HAND: 'lower-hand',
    PROMOTE: 'promote',
    DEMOTE: 'demote',
    HOST_MUTE: 'host-mute',
    KICK: 'kick',
    END_ROOM: 'end-room',
    CHAT_SEND: 'chat-send',
    REACTION_SEND: 'reaction-send',
    MAKE_COHOST: 'make-cohost',
    REMOVE_COHOST: 'remove-cohost',
    PIN_LINK: 'pin-link',
    UNPIN_LINK: 'unpin-link',

    // server -> client
    ADD_PEER: 'add-peer',
    REMOVE_PEER: 'remove-peer',
    ICE_CANDIDATE: 'ice-candidate',
    SESSION_DESCRIPTION: 'session-description',
    PARTICIPANT_JOINED: 'participant-joined',
    PARTICIPANT_UPDATED: 'participant-updated',
    KICKED: 'kicked',
    ROOM_ENDED: 'room-ended',
    SESSION_REPLACED: 'session-replaced',
    CHAT_MESSAGE: 'chat-message',
    REACTION: 'reaction',
    ROOM_UPDATED: 'room-updated',
    NOTIFICATION: 'notification',
};

const REACTIONS = ['👏', '😂', '❤️', '🔥', '👍', '🎉'];

module.exports = ACTIONS;
module.exports.REACTIONS = REACTIONS;
