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

const api = () => request(ctx.app);
const inAnHour = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

async function open(cookie) {
    const s = connect(ctx.url, cookie);
    sockets.push(s);
    await once(s, 'connect');
    return s;
}

async function newRoom(cookie, body = {}) {
    const res = await api()
        .post('/api/rooms')
        .set('Cookie', cookie)
        .send({ topic: 'Extras room', roomType: 'open', ...body });
    return res;
}

describe('room description', () => {
    test('is stored, returned and length-checked', async () => {
        const a = await makeUser();
        const res = await newRoom(a.cookie, { description: 'Bring questions about React.' });
        expect(res.status).toBe(201);
        expect(res.body.description).toBe('Bring questions about React.');
        expect((await newRoom(a.cookie, { description: 'x'.repeat(301) })).status).toBe(400);
    });
});

describe('scheduled rooms', () => {
    test('create, list, subscribe, cannot join before start, start notifies subscribers', async () => {
        const host = await makeUser({ name: 'Host' });
        const fan = await makeUser({ name: 'Fan' });
        const follower = await makeUser({ name: 'Follower' });
        await api().post(`/api/users/${host.id}/follow`).set('Cookie', follower.cookie);

        const created = await newRoom(host.cookie, { topic: 'Friday AMA', scheduledFor: inAnHour() });
        expect(created.status).toBe(201);
        expect(created.body.status).toBe('scheduled');
        const roomId = created.body.id;

        // Not in the live list; in upcoming.
        expect((await api().get('/api/rooms').set('Cookie', fan.cookie)).body).toEqual([]);
        const upcoming = await api().get('/api/rooms/upcoming').set('Cookie', fan.cookie);
        expect(upcoming.body.map((r) => [r.topic, r.subscribed])).toEqual([['Friday AMA', false]]);

        const sub = await api().post(`/api/rooms/${roomId}/subscribe`).set('Cookie', fan.cookie);
        expect(sub.body).toMatchObject({ subscribed: true, subscriberCount: 1 });

        // The room page loads, but joining waits for the start.
        const page = await api().get(`/api/rooms/${roomId}`).set('Cookie', fan.cookie);
        expect(page.body).toMatchObject({ status: 'scheduled', subscribed: true });
        const fanSocket = await open(fan.cookie);
        const early = await emitAck(fanSocket, ACTIONS.JOIN, { roomId });
        expect(early).toMatchObject({ ok: false, error: 'This room has not started yet' });

        // Only the host can start it.
        expect((await api().post(`/api/rooms/${roomId}/start`).set('Cookie', fan.cookie)).status).toBe(403);

        const followerSocket = await open(follower.cookie);
        const fanNotice = waitFor(fanSocket, ACTIONS.NOTIFICATION, (n) => n.roomId === roomId);
        const followerNotice = waitFor(followerSocket, ACTIONS.NOTIFICATION, (n) => n.roomId === roomId);
        const started = await api().post(`/api/rooms/${roomId}/start`).set('Cookie', host.cookie);
        expect(started.status).toBe(200);
        expect(started.body.status).toBe('live');
        expect(await fanNotice).toMatchObject({ kind: 'room-live', title: 'Host is live', body: 'Friday AMA' });
        await followerNotice;

        expect((await api().post(`/api/rooms/${roomId}/start`).set('Cookie', host.cookie)).status).toBe(409);
        expect((await emitAck(fanSocket, ACTIONS.JOIN, { roomId })).ok).toBe(true);
    });

    test('times in the past or too far ahead are refused', async () => {
        const a = await makeUser();
        expect((await newRoom(a.cookie, { scheduledFor: new Date(Date.now() - 1000).toISOString() })).status).toBe(400);
        const farAway = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000).toISOString();
        expect((await newRoom(a.cookie, { scheduledFor: farAway })).status).toBe(400);
        expect((await newRoom(a.cookie, { scheduledFor: 'tomorrow' })).status).toBe(400);
        expect((await newRoom(a.cookie, { scheduledFor: '' })).body.status).toBe('live');
    });

    test('rooms whose time passed long ago drop off the upcoming list', async () => {
        const a = await makeUser();
        const RoomModel = require('../models/room-model');
        const room = (await newRoom(a.cookie, { topic: 'Forgotten', scheduledFor: inAnHour() })).body;
        await RoomModel.updateOne({ _id: room.id }, { scheduledFor: new Date(Date.now() - 3 * 60 * 60 * 1000) });
        expect((await api().get('/api/rooms/upcoming').set('Cookie', a.cookie)).body).toEqual([]);
    });

    test('unsubscribe and private scheduled rooms', async () => {
        const host = await makeUser();
        const other = await makeUser();
        const priv = await newRoom(host.cookie, { roomType: 'private', scheduledFor: inAnHour() });
        // Hidden from others' upcoming list, shown in the owner's.
        expect((await api().get('/api/rooms/upcoming').set('Cookie', other.cookie)).body).toEqual([]);
        expect((await api().get('/api/rooms/upcoming').set('Cookie', host.cookie)).body).toHaveLength(1);
        expect((await api().post(`/api/rooms/${priv.body.id}/subscribe`).set('Cookie', other.cookie)).status).toBe(403);
        const ok = await api().post(`/api/rooms/${priv.body.id}/subscribe?code=${priv.body.inviteCode}`).set('Cookie', other.cookie);
        expect(ok.body.subscribed).toBe(true);
        const off = await api().delete(`/api/rooms/${priv.body.id}/subscribe`).set('Cookie', other.cookie);
        expect(off.body).toMatchObject({ subscribed: false, subscriberCount: 0 });
    });
});

describe('live notifications', () => {
    test('followers hear when a public room starts, not a private one', async () => {
        const host = await makeUser({ name: 'Host' });
        const fan = await makeUser();
        await api().post(`/api/users/${host.id}/follow`).set('Cookie', fan.cookie);
        const s = await open(fan.cookie);
        const seen = [];
        s.on(ACTIONS.NOTIFICATION, (n) => seen.push(n.body));
        await newRoom(host.cookie, { topic: 'Secret', roomType: 'private' });
        await newRoom(host.cookie, { topic: 'Public talk' });
        await waitFor(s, ACTIONS.NOTIFICATION, () => true).catch(() => {});
        await new Promise((r) => setTimeout(r, 200));
        expect(seen).toEqual(['Public talk']);
    });
});

describe('co-hosts and moderation', () => {
    async function threeInRoom() {
        const host = await makeUser({ name: 'Host' });
        const co = await makeUser({ name: 'Co' });
        const guest = await makeUser({ name: 'Guest' });
        const room = (await newRoom(host.cookie)).body;
        const hs = await open(host.cookie);
        const cs = await open(co.cookie);
        const gs = await open(guest.cookie);
        await emitAck(hs, ACTIONS.JOIN, { roomId: room.id });
        await emitAck(cs, ACTIONS.JOIN, { roomId: room.id });
        await emitAck(gs, ACTIONS.JOIN, { roomId: room.id });
        return { host, co, guest, room, hs, cs, gs };
    }

    test('host makes a co-host, who can then moderate listeners but not the host', async () => {
        const { host, co, guest, room, hs, cs, gs } = await threeInRoom();

        // Before: a listener cannot moderate.
        expect((await emitAck(cs, ACTIONS.PROMOTE, { userId: guest.id })).ok).toBe(false);

        const update = waitFor(gs, ACTIONS.PARTICIPANT_UPDATED, ({ participant }) => participant.id === co.id);
        expect((await emitAck(hs, ACTIONS.MAKE_COHOST, { userId: co.id })).ok).toBe(true);
        expect((await update).participant.role).toBe('cohost');

        // A co-host can unmute (they are on stage) and promote a listener.
        cs.emit(ACTIONS.UNMUTE);
        await waitFor(hs, ACTIONS.PARTICIPANT_UPDATED, ({ participant }) => participant.id === co.id && !participant.muted);
        expect((await emitAck(cs, ACTIONS.PROMOTE, { userId: guest.id })).ok).toBe(true);

        // Not allowed: acting on the host, ending the room, making co-hosts.
        expect((await emitAck(cs, ACTIONS.HOST_MUTE, { userId: host.id })).ok).toBe(false);
        expect((await emitAck(cs, ACTIONS.KICK, { userId: host.id })).ok).toBe(false);
        expect((await emitAck(cs, ACTIONS.END_ROOM, {})).ok).toBe(false);
        expect((await emitAck(cs, ACTIONS.MAKE_COHOST, { userId: guest.id })).ok).toBe(false);

        // The role survives a rejoin.
        cs.disconnect();
        const cs2 = await open(co.cookie);
        expect((await emitAck(cs2, ACTIONS.JOIN, { roomId: room.id })).you.role).toBe('cohost');

        // Host takes the role back.
        expect((await emitAck(hs, ACTIONS.REMOVE_COHOST, { userId: co.id })).ok).toBe(true);
        const after = await emitAck(cs2, ACTIONS.JOIN, { roomId: room.id });
        expect(after.you.role).toBe('speaker');
    });

    test('a co-host cannot act on another co-host', async () => {
        const { co, guest, hs, cs, gs } = await threeInRoom();
        await emitAck(hs, ACTIONS.MAKE_COHOST, { userId: co.id });
        await emitAck(hs, ACTIONS.MAKE_COHOST, { userId: guest.id });
        expect((await emitAck(cs, ACTIONS.KICK, { userId: guest.id })).ok).toBe(false);
        expect((await emitAck(gs, ACTIONS.DEMOTE, { userId: co.id })).ok).toBe(false);
    });

    test('raised hands carry the time they went up', async () => {
        const { co, guest, hs, cs, gs } = await threeInRoom();
        const first = waitFor(hs, ACTIONS.PARTICIPANT_UPDATED, ({ participant }) => participant.id === co.id && participant.handRaised);
        cs.emit(ACTIONS.RAISE_HAND);
        const a = (await first).participant.handRaisedAt;
        await new Promise((r) => setTimeout(r, 20));
        const second = waitFor(hs, ACTIONS.PARTICIPANT_UPDATED, ({ participant }) => participant.id === guest.id && participant.handRaised);
        gs.emit(ACTIONS.RAISE_HAND);
        const b = (await second).participant.handRaisedAt;
        expect(typeof a).toBe('number');
        expect(b).toBeGreaterThan(a);
        const lowered = waitFor(hs, ACTIONS.PARTICIPANT_UPDATED, ({ participant }) => participant.id === co.id && !participant.handRaised);
        cs.emit(ACTIONS.LOWER_HAND);
        expect((await lowered).participant.handRaisedAt).toBeNull();
    });

    test('a user blocked by the host cannot join any of their rooms', async () => {
        const host = await makeUser();
        const pest = await makeUser();
        const room = (await newRoom(host.cookie)).body;
        await api().post(`/api/users/${pest.id}/block`).set('Cookie', host.cookie);
        const s = await open(pest.cookie);
        expect(await emitAck(s, ACTIONS.JOIN, { roomId: room.id })).toMatchObject({ ok: false, error: 'You cannot join this room' });
    });
});

describe('pinned links', () => {
    test('host pins up to 3 safe links; everyone sees updates; listeners cannot pin', async () => {
        const host = await makeUser();
        const guest = await makeUser();
        const room = (await newRoom(host.cookie)).body;
        const hs = await open(host.cookie);
        const gs = await open(guest.cookie);
        await emitAck(hs, ACTIONS.JOIN, { roomId: room.id });
        await emitAck(gs, ACTIONS.JOIN, { roomId: room.id });

        expect((await emitAck(gs, ACTIONS.PIN_LINK, { title: 'x', url: 'https://example.com' })).ok).toBe(false);
        expect((await emitAck(hs, ACTIONS.PIN_LINK, { title: 'bad', url: 'javascript:alert(1)' })).ok).toBe(false);
        expect((await emitAck(hs, ACTIONS.PIN_LINK, { title: '', url: 'https://example.com' })).ok).toBe(false);

        const seen = waitFor(gs, ACTIONS.ROOM_UPDATED, ({ links }) => links.length === 1);
        expect((await emitAck(hs, ACTIONS.PIN_LINK, { title: 'Slides', url: 'https://example.com/slides' })).ok).toBe(true);
        const { links } = await seen;
        expect(links[0]).toMatchObject({ title: 'Slides', url: 'https://example.com/slides' });

        await emitAck(hs, ACTIONS.PIN_LINK, { title: 'Two', url: 'https://example.com/2' });
        await emitAck(hs, ACTIONS.PIN_LINK, { title: 'Three', url: 'https://example.com/3' });
        const full = await emitAck(hs, ACTIONS.PIN_LINK, { title: 'Four', url: 'https://example.com/4' });
        expect(full).toMatchObject({ ok: false, error: 'You can pin up to 3 links. Unpin one first.' });

        // The room page returns them; unpin removes one.
        const page = await api().get(`/api/rooms/${room.id}`).set('Cookie', guest.cookie);
        expect(page.body.links).toHaveLength(3);
        const gone = waitFor(gs, ACTIONS.ROOM_UPDATED, ({ links: l }) => l.length === 2);
        expect((await emitAck(hs, ACTIONS.UNPIN_LINK, { linkId: links[0].id })).ok).toBe(true);
        await gone;
    });
});
