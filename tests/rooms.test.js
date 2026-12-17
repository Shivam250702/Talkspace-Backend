const { startTestServer, clearDb, makeUser } = require('./helpers');
const request = require('supertest');

let ctx;
beforeAll(async () => {
    ctx = await startTestServer();
});
afterAll(() => ctx.stop());
beforeEach(clearDb);

const create = (cookie, body) => request(ctx.app).post('/api/rooms').set('Cookie', cookie).send(body);

test('rooms need an activated account', async () => {
    const { cookie } = await makeUser({ activated: false });
    expect((await create(cookie, { topic: 'Hello world', roomType: 'open' })).status).toBe(403);
    expect((await request(ctx.app).get('/api/rooms')).status).toBe(401);
});

test('create validates topic and type', async () => {
    const { cookie } = await makeUser();
    expect((await create(cookie, { topic: 'x', roomType: 'open' })).status).toBe(400);
    expect((await create(cookie, { topic: 'Valid topic', roomType: 'secret' })).status).toBe(400);
});

test('open and social rooms are listed, private rooms are not', async () => {
    const { cookie } = await makeUser();
    await create(cookie, { topic: 'Open chat', roomType: 'open' });
    await create(cookie, { topic: 'Social hangout', roomType: 'social' });
    const priv = await create(cookie, { topic: 'Secret plans', roomType: 'private' });
    expect(priv.status).toBe(201);
    expect(priv.body.inviteCode).toBeTruthy();

    const list = await request(ctx.app).get('/api/rooms').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(list.body.map((r) => r.topic).sort()).toEqual(['Open chat', 'Social hangout']);
    expect(list.body[0].totalPeople).toBe(0);
    expect(list.body[0].speakers[0].name).toBe('Test User');
    expect(list.body[0].speakers[0].phone).toBeUndefined();
});

test('search filters by topic, case-insensitive, regex-safe', async () => {
    const { cookie } = await makeUser();
    await create(cookie, { topic: 'Machine learning chat', roomType: 'open' });
    await create(cookie, { topic: 'Frontend frameworks', roomType: 'open' });
    const res = await request(ctx.app).get('/api/rooms?q=LEARN').set('Cookie', cookie);
    expect(res.body.map((r) => r.topic)).toEqual(['Machine learning chat']);
    const weird = await request(ctx.app).get('/api/rooms?q=' + encodeURIComponent('(.*')).set('Cookie', cookie);
    expect(weird.status).toBe(200);
    expect(weird.body).toEqual([]);
});

test('private rooms need the invite code', async () => {
    const owner = await makeUser({ name: 'Owner' });
    const guest = await makeUser({ name: 'Guest' });
    const { body: room } = await create(owner.cookie, { topic: 'Team sync', roomType: 'private' });

    expect((await request(ctx.app).get(`/api/rooms/${room.id}`).set('Cookie', guest.cookie)).status).toBe(403);
    const ok = await request(ctx.app).get(`/api/rooms/${room.id}?code=${room.inviteCode}`).set('Cookie', guest.cookie);
    expect(ok.status).toBe(200);
    expect(ok.body.inviteCode).toBeUndefined();

    const ownerView = await request(ctx.app).get(`/api/rooms/${room.id}`).set('Cookie', owner.cookie);
    expect(ownerView.body.inviteCode).toBe(room.inviteCode);

    const resolved = await request(ctx.app).get(`/api/rooms/invite/${room.inviteCode}`).set('Cookie', guest.cookie);
    expect(resolved.body).toEqual({ id: room.id, code: room.inviteCode });
    expect((await request(ctx.app).get('/api/rooms/invite/nope').set('Cookie', guest.cookie)).status).toBe(404);
});

test('a bad room id is a 404, not a crash', async () => {
    const { cookie } = await makeUser();
    expect((await request(ctx.app).get('/api/rooms/not-an-id').set('Cookie', cookie)).status).toBe(404);
    expect((await request(ctx.app).get('/api/rooms/507f1f77bcf86cd799439011').set('Cookie', cookie)).status).toBe(404);
});

test('only the owner can end a room, and ended rooms disappear', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const { body: room } = await create(owner.cookie, { topic: 'Short room', roomType: 'open' });
    expect((await request(ctx.app).delete(`/api/rooms/${room.id}`).set('Cookie', other.cookie)).status).toBe(403);
    expect((await request(ctx.app).delete(`/api/rooms/${room.id}`).set('Cookie', owner.cookie)).status).toBe(200);
    expect((await request(ctx.app).get(`/api/rooms/${room.id}`).set('Cookie', owner.cookie)).status).toBe(410);
    expect((await request(ctx.app).get('/api/rooms').set('Cookie', owner.cookie)).body).toEqual([]);
});
