const { startTestServer, clearDb, makeUser, connect, once, emitAck, waitFor } = require('./helpers');
const request = require('supertest');
const ACTIONS = require('../actions');

let ctx;
let sockets = [];
beforeAll(async () => {
    ctx = await startTestServer();
});
afterAll(() => ctx.stop());
beforeEach(clearDb);
afterEach(() => {
    sockets.forEach((s) => s.disconnect());
    sockets = [];
});

async function open(cookie) {
    const s = connect(ctx.url, cookie);
    sockets.push(s);
    await once(s, 'connect');
    return s;
}

async function newRoom(cookie, roomType = 'open') {
    const res = await request(ctx.app).post('/api/rooms').set('Cookie', cookie).send({ topic: 'Socket room', roomType });
    return res.body;
}

test('connections without a valid cookie are refused', async () => {
    const s = connect(ctx.url, 'accessToken=garbage');
    sockets.push(s);
    const err = await once(s, 'connect_error');
    expect(err.message).toBe('unauthorized');

    const inactive = await makeUser({ activated: false });
    const s2 = connect(ctx.url, inactive.cookie);
    sockets.push(s2);
    expect((await once(s2, 'connect_error')).message).toBe('unauthorized');
});

test('identity comes from the token, and roles are assigned by the server', async () => {
    const host = await makeUser({ name: 'Host' });
    const guest = await makeUser({ name: 'Guest' });
    const room = await newRoom(host.cookie);

    const hs = await open(host.cookie);
    const hostJoin = await emitAck(hs, ACTIONS.JOIN, { roomId: room.id });
    expect(hostJoin.ok).toBe(true);
    expect(hostJoin.you.role).toBe('host');

    const gs = await open(guest.cookie);
    const peerForHost = once(hs, ACTIONS.ADD_PEER);
    // A spoofed user object in the payload is ignored.
    const guestJoin = await emitAck(gs, ACTIONS.JOIN, { roomId: room.id, user: { id: host.id, name: 'Fake' } });
    expect(guestJoin.ok).toBe(true);
    expect(guestJoin.you).toMatchObject({ id: guest.id, name: 'Guest', role: 'listener', muted: true });
    expect(guestJoin.participants).toHaveLength(2);
    expect((await peerForHost).user.name).toBe('Guest');

    const list = await request(ctx.app).get('/api/rooms').set('Cookie', host.cookie);
    expect(list.body[0].totalPeople).toBe(2);
});

test('social rooms make everyone a speaker', async () => {
    const host = await makeUser();
    const guest = await makeUser();
    const room = await newRoom(host.cookie, 'social');
    await emitAck(await open(host.cookie), ACTIONS.JOIN, { roomId: room.id });
    const join = await emitAck(await open(guest.cookie), ACTIONS.JOIN, { roomId: room.id });
    expect(join.you.role).toBe('speaker');
});

test('raise hand, promote, unmute, demote', async () => {
    const host = await makeUser();
    const guest = await makeUser();
    const room = await newRoom(host.cookie);
    const hs = await open(host.cookie);
    await emitAck(hs, ACTIONS.JOIN, { roomId: room.id });
    const gs = await open(guest.cookie);
    await emitAck(gs, ACTIONS.JOIN, { roomId: room.id });

    // A listener cannot unmute.
    gs.emit(ACTIONS.UNMUTE);
    const hand = waitFor(hs, ACTIONS.PARTICIPANT_UPDATED, (d) => d.participant.id === guest.id);
    gs.emit(ACTIONS.RAISE_HAND);
    expect((await hand).participant).toMatchObject({ handRaised: true, muted: true, role: 'listener' });

    // A non-host cannot promote.
    expect((await emitAck(gs, ACTIONS.PROMOTE, { userId: guest.id })).ok).toBe(false);

    const promoted = waitFor(gs, ACTIONS.PARTICIPANT_UPDATED, (d) => d.participant.role === 'speaker');
    expect((await emitAck(hs, ACTIONS.PROMOTE, { userId: guest.id })).ok).toBe(true);
    expect((await promoted).participant.handRaised).toBe(false);

    const unmuted = waitFor(hs, ACTIONS.PARTICIPANT_UPDATED, (d) => d.participant.muted === false);
    gs.emit(ACTIONS.UNMUTE);
    expect((await unmuted).participant.id).toBe(guest.id);

    const forced = waitFor(gs, ACTIONS.PARTICIPANT_UPDATED, (d) => d.participant.muted === true);
    await emitAck(hs, ACTIONS.HOST_MUTE, { userId: guest.id });
    await forced;

    const demoted = waitFor(gs, ACTIONS.PARTICIPANT_UPDATED, (d) => d.participant.role === 'listener');
    await emitAck(hs, ACTIONS.DEMOTE, { userId: guest.id });
    await demoted;
});

test('kicked users are removed and cannot rejoin', async () => {
    const host = await makeUser();
    const guest = await makeUser();
    const room = await newRoom(host.cookie);
    const hs = await open(host.cookie);
    await emitAck(hs, ACTIONS.JOIN, { roomId: room.id });
    const gs = await open(guest.cookie);
    await emitAck(gs, ACTIONS.JOIN, { roomId: room.id });

    const kicked = once(gs, ACTIONS.KICKED);
    const removed = waitFor(hs, ACTIONS.REMOVE_PEER, (d) => d.userId === guest.id);
    expect((await emitAck(hs, ACTIONS.KICK, { userId: guest.id })).ok).toBe(true);
    await kicked;
    await removed;
    const again = await emitAck(gs, ACTIONS.JOIN, { roomId: room.id });
    expect(again).toEqual({ ok: false, error: 'You were removed from this room' });
});

test('private rooms need the code over the socket too', async () => {
    const host = await makeUser();
    const guest = await makeUser();
    const room = await newRoom(host.cookie, 'private');
    const gs = await open(guest.cookie);
    expect((await emitAck(gs, ACTIONS.JOIN, { roomId: room.id })).ok).toBe(false);
    expect((await emitAck(gs, ACTIONS.JOIN, { roomId: room.id, code: room.inviteCode })).ok).toBe(true);
});

test('chat is broadcast, validated and kept for late joiners', async () => {
    const host = await makeUser({ name: 'Host' });
    const guest = await makeUser();
    const room = await newRoom(host.cookie);
    const hs = await open(host.cookie);
    await emitAck(hs, ACTIONS.JOIN, { roomId: room.id });

    expect((await emitAck(hs, ACTIONS.CHAT_SEND, { text: '   ' })).ok).toBe(false);
    expect((await emitAck(hs, ACTIONS.CHAT_SEND, { text: 'x'.repeat(501) })).ok).toBe(false);
    const msg = once(hs, ACTIONS.CHAT_MESSAGE);
    expect((await emitAck(hs, ACTIONS.CHAT_SEND, { text: 'hello room' })).ok).toBe(true);
    expect(await msg).toMatchObject({ text: 'hello room', user: { name: 'Host' } });

    const join = await emitAck(await open(guest.cookie), ACTIONS.JOIN, { roomId: room.id });
    expect(join.chat.map((m) => m.text)).toEqual(['hello room']);
});

test('signalling is only relayed inside the same room', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const roomA = await newRoom(a.cookie);
    const roomB = await newRoom(b.cookie);
    const sa = await open(a.cookie);
    const sb = await open(b.cookie);
    await emitAck(sa, ACTIONS.JOIN, { roomId: roomA.id });
    await emitAck(sb, ACTIONS.JOIN, { roomId: roomB.id });

    let leaked = false;
    sb.on(ACTIONS.SESSION_DESCRIPTION, () => {
        leaked = true;
    });
    sa.emit(ACTIONS.RELAY_SDP, { peerId: sb.id, sessionDescription: { type: 'offer', sdp: 'x' } });
    await new Promise((r) => setTimeout(r, 200));
    expect(leaked).toBe(false);
});

test('ending a room notifies everyone in it', async () => {
    const host = await makeUser();
    const guest = await makeUser();
    const room = await newRoom(host.cookie);
    const hs = await open(host.cookie);
    await emitAck(hs, ACTIONS.JOIN, { roomId: room.id });
    const gs = await open(guest.cookie);
    await emitAck(gs, ACTIONS.JOIN, { roomId: room.id });

    const ended = once(gs, ACTIONS.ROOM_ENDED);
    expect((await emitAck(hs, ACTIONS.END_ROOM, {})).ok).toBe(true);
    await ended;
    expect((await emitAck(gs, ACTIONS.JOIN, { roomId: room.id })).error).toBe('This room has ended');
});

test('opening the room in a second tab replaces the first', async () => {
    const user = await makeUser();
    const room = await newRoom(user.cookie);
    const first = await open(user.cookie);
    await emitAck(first, ACTIONS.JOIN, { roomId: room.id });
    const replaced = once(first, ACTIONS.SESSION_REPLACED);
    const second = await open(user.cookie);
    const join = await emitAck(second, ACTIONS.JOIN, { roomId: room.id });
    await replaced;
    expect(join.participants).toHaveLength(1);
});
