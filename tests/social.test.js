const { startTestServer, clearDb, makeUser } = require('./helpers');
const request = require('supertest');
const config = require('../config');
const otpService = require('../services/otp-service');

let ctx;
beforeAll(async () => {
    ctx = await startTestServer();
});
afterAll(() => ctx.stop());
beforeEach(clearDb);
afterEach(() => jest.restoreAllMocks());

const api = () => request(ctx.app);

describe('sign-in helpers', () => {
    test('send-otp shows the code only when the dev log is on and used', async () => {
        jest.spyOn(otpService, 'send').mockResolvedValue('log');
        const before = config.otpDevLog;
        try {
            config.otpDevLog = true;
            const res = await api().post('/api/send-otp').send({ phone: '+919876543210' });
            expect(res.body.devOtp).toMatch(/^\d{6}$/);
            config.otpDevLog = false;
            const res2 = await api().post('/api/send-otp').send({ phone: '+919876543210' });
            expect(res2.body.devOtp).toBeUndefined();
        } finally {
            config.otpDevLog = before;
        }
    });

    test('send-otp never shows the code when it went out by SMS', async () => {
        jest.spyOn(otpService, 'send').mockResolvedValue('sms');
        const before = config.otpDevLog;
        try {
            config.otpDevLog = true;
            const res = await api().post('/api/send-otp').send({ phone: '+919876543210' });
            expect(res.body.devOtp).toBeUndefined();
        } finally {
            config.otpDevLog = before;
        }
    });

    test('soft refresh answers 200 when signed out, plain refresh still 401', async () => {
        const soft = await api().get('/api/refresh?soft=1');
        expect(soft.status).toBe(200);
        expect(soft.body).toEqual({ user: null, auth: false });
        expect((await api().get('/api/refresh')).status).toBe(401);
        expect((await api().get('/api/refresh?soft=1').set('Cookie', 'refreshToken=junk')).body.auth).toBe(false);
    });
});

describe('profiles', () => {
    test('a profile shows public fields and counts, never phone or email', async () => {
        const a = await makeUser({ name: 'Asha' });
        const b = await makeUser({ name: 'Bilal' });
        const res = await api().get(`/api/users/${b.id}`).set('Cookie', a.cookie);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ id: b.id, name: 'Bilal', followers: 0, following: 0, isMe: false, isFollowing: false });
        expect(res.body.phone).toBeUndefined();
        expect(res.body.email).toBeUndefined();
    });

    test('unknown or bad ids are 404', async () => {
        const a = await makeUser();
        expect((await api().get('/api/users/nope').set('Cookie', a.cookie)).status).toBe(404);
        expect((await api().get('/api/users/0123456789abcdef01234567').set('Cookie', a.cookie)).status).toBe(404);
    });

    test('PATCH /api/me updates name and bio and validates them', async () => {
        const a = await makeUser({ name: 'Asha' });
        const res = await api().patch('/api/me').set('Cookie', a.cookie).send({ name: 'Asha K', bio: 'I talk about chai.' });
        expect(res.status).toBe(200);
        expect(res.body.user).toMatchObject({ name: 'Asha K', bio: 'I talk about chai.' });
        expect((await api().patch('/api/me').set('Cookie', a.cookie).send({ bio: 'x'.repeat(161) })).status).toBe(400);
        expect((await api().patch('/api/me').set('Cookie', a.cookie).send({})).status).toBe(400);
        expect((await api().patch('/api/me').set('Cookie', a.cookie).send({ name: '' })).status).toBe(400);
    });
});

describe('following', () => {
    test('follow, counts, lists, unfollow', async () => {
        const a = await makeUser({ name: 'Asha' });
        const b = await makeUser({ name: 'Bilal' });
        const f = await api().post(`/api/users/${b.id}/follow`).set('Cookie', a.cookie);
        expect(f.body).toMatchObject({ isFollowing: true, followers: 1 });
        // Following twice is harmless.
        await api().post(`/api/users/${b.id}/follow`).set('Cookie', a.cookie);

        const profile = await api().get(`/api/users/${b.id}`).set('Cookie', a.cookie);
        expect(profile.body).toMatchObject({ followers: 1, isFollowing: true });
        const mine = await api().get(`/api/users/${a.id}`).set('Cookie', b.cookie);
        expect(mine.body).toMatchObject({ following: 1, followsYou: true });

        const followers = await api().get(`/api/users/${b.id}/followers`).set('Cookie', a.cookie);
        expect(followers.body.map((u) => u.name)).toEqual(['Asha']);
        const following = await api().get(`/api/users/${a.id}/following`).set('Cookie', a.cookie);
        expect(following.body.map((u) => u.name)).toEqual(['Bilal']);

        const u = await api().delete(`/api/users/${b.id}/follow`).set('Cookie', a.cookie);
        expect(u.body).toMatchObject({ isFollowing: false, followers: 0 });
    });

    test('you cannot follow yourself', async () => {
        const a = await makeUser();
        expect((await api().post(`/api/users/${a.id}/follow`).set('Cookie', a.cookie)).status).toBe(400);
    });

    test('rooms with people you follow come first', async () => {
        const a = await makeUser({ name: 'Asha' });
        const b = await makeUser({ name: 'Bilal' });
        const c = await makeUser({ name: 'Chen' });
        await api().post('/api/rooms').set('Cookie', b.cookie).send({ topic: 'Bilal room', roomType: 'open' });
        await api().post('/api/rooms').set('Cookie', c.cookie).send({ topic: 'Chen room', roomType: 'open' });
        await api().post(`/api/users/${b.id}/follow`).set('Cookie', a.cookie);
        const list = await api().get('/api/rooms').set('Cookie', a.cookie);
        expect(list.body.map((r) => [r.topic, r.fromFollowing])).toEqual([
            ['Bilal room', true],
            ['Chen room', false],
        ]);
    });
});

describe('blocking', () => {
    test('blocking removes follows both ways and stops following again', async () => {
        const a = await makeUser();
        const b = await makeUser();
        await api().post(`/api/users/${b.id}/follow`).set('Cookie', a.cookie);
        await api().post(`/api/users/${a.id}/follow`).set('Cookie', b.cookie);
        expect((await api().post(`/api/users/${b.id}/block`).set('Cookie', a.cookie)).body.blocked).toBe(true);

        const counts = await api().get(`/api/users/${a.id}`).set('Cookie', a.cookie);
        expect(counts.body).toMatchObject({ followers: 0, following: 0 });
        expect((await api().post(`/api/users/${a.id}/follow`).set('Cookie', b.cookie)).status).toBe(403);
        expect((await api().post(`/api/users/${b.id}/follow`).set('Cookie', a.cookie)).status).toBe(403);

        const list = await api().get('/api/blocks').set('Cookie', a.cookie);
        expect(list.body.map((u) => u.id)).toEqual([b.id]);
    });

    test('the blocked person cannot see the blocker or join their rooms; rooms hide both ways', async () => {
        const host = await makeUser({ name: 'Host' });
        const pest = await makeUser({ name: 'Pest' });
        const room = (await api().post('/api/rooms').set('Cookie', host.cookie).send({ topic: 'Mine', roomType: 'open' })).body;
        await api().post(`/api/users/${pest.id}/block`).set('Cookie', host.cookie);

        expect((await api().get(`/api/users/${host.id}`).set('Cookie', pest.cookie)).status).toBe(404);
        expect((await api().get(`/api/rooms/${room.id}`).set('Cookie', pest.cookie)).status).toBe(403);
        expect((await api().get('/api/rooms').set('Cookie', pest.cookie)).body).toEqual([]);

        // The blocker does not see the blocked person's rooms either.
        await api().post('/api/rooms').set('Cookie', pest.cookie).send({ topic: 'Theirs', roomType: 'open' });
        const hostList = await api().get('/api/rooms').set('Cookie', host.cookie);
        expect(hostList.body.map((r) => r.topic)).toEqual(['Mine']);

        await api().delete(`/api/users/${pest.id}/block`).set('Cookie', host.cookie);
        expect((await api().get(`/api/rooms/${room.id}`).set('Cookie', pest.cookie)).status).toBe(200);
    });
});

describe('reports', () => {
    test('report someone once; duplicates are folded; validation', async () => {
        const a = await makeUser();
        const b = await makeUser();
        const first = await api().post('/api/reports').set('Cookie', a.cookie).send({ userId: b.id, reason: 'spam', details: 'links' });
        expect(first.status).toBe(201);
        const again = await api().post('/api/reports').set('Cookie', a.cookie).send({ userId: b.id, reason: 'spam' });
        expect(again.status).toBe(200);
        expect(again.body.id).toBe(first.body.id);

        expect((await api().post('/api/reports').set('Cookie', a.cookie).send({ userId: a.id, reason: 'spam' })).status).toBe(400);
        expect((await api().post('/api/reports').set('Cookie', a.cookie).send({ userId: b.id, reason: 'boring' })).status).toBe(400);
        expect((await api().post('/api/reports').send({ userId: b.id, reason: 'spam' })).status).toBe(401);
    });
});

describe('push', () => {
    test('without VAPID keys push is reported off and subscribing is refused', async () => {
        const a = await makeUser();
        expect((await api().get('/api/push/key').set('Cookie', a.cookie)).body).toEqual({ enabled: false, publicKey: null });
        const sub = { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'x'.repeat(20), auth: 'y'.repeat(10) } };
        expect((await api().post('/api/push/subscribe').set('Cookie', a.cookie).send(sub)).status).toBe(503);
    });
});
