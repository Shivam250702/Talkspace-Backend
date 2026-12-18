const { startTestServer, clearDb } = require('./helpers');
const request = require('supertest');
const otpService = require('../services/otp-service');

let ctx;
let lastOtp;

beforeAll(async () => {
    ctx = await startTestServer();
});
afterAll(() => ctx.stop());
beforeEach(async () => {
    await clearDb();
    lastOtp = null;
    jest.spyOn(otpService, 'send').mockImplementation(async (_to, otp) => {
        lastOtp = String(otp);
        return 'log';
    });
});
afterEach(() => jest.restoreAllMocks());

function cookiesOf(res) {
    return (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
}

async function login(agentPhone = '+919876543210') {
    const sent = await request(ctx.app).post('/api/send-otp').send({ phone: agentPhone });
    const res = await request(ctx.app)
        .post('/api/verify-otp')
        .send({ phone: agentPhone, otp: lastOtp, hash: sent.body.hash });
    return { sent, res };
}

test('send-otp never returns the code', async () => {
    const res = await request(ctx.app).post('/api/send-otp').send({ phone: '+919876543210' });
    expect(res.status).toBe(200);
    expect(res.body.hash).toMatch(/^[0-9a-f]{64}\.\d+$/);
    expect(JSON.stringify(res.body)).not.toContain(lastOtp);
    expect(res.body.console_otp).toBeUndefined();
});

test('send-otp validates input', async () => {
    expect((await request(ctx.app).post('/api/send-otp').send({})).status).toBe(400);
    expect((await request(ctx.app).post('/api/send-otp').send({ phone: 'abc' })).status).toBe(400);
    expect((await request(ctx.app).post('/api/send-otp').send({ email: 'nope' })).status).toBe(400);
    expect(
        (await request(ctx.app).post('/api/send-otp').send({ phone: '+919876543210', email: 'a@b.co' })).status
    ).toBe(400);
});

test('a wrong OTP is rejected and creates no user or session', async () => {
    const UserModel = require('../models/user-models');
    const sent = await request(ctx.app).post('/api/send-otp').send({ phone: '+919876543210' });
    const wrong = lastOtp === '123456' ? '654321' : '123456';
    const res = await request(ctx.app)
        .post('/api/verify-otp')
        .send({ phone: '+919876543210', otp: wrong, hash: sent.body.hash });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Invalid OTP');
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await UserModel.countDocuments()).toBe(0);
});

test('an expired OTP is rejected', async () => {
    const sent = await request(ctx.app).post('/api/send-otp').send({ phone: '+919876543210' });
    const [hash] = sent.body.hash.split('.');
    const res = await request(ctx.app)
        .post('/api/verify-otp')
        .send({ phone: '+919876543210', otp: lastOtp, hash: `${hash}.${Date.now() - 1000}` });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/expired/i);
});

test('an OTP for one phone does not work for another', async () => {
    const sent = await request(ctx.app).post('/api/send-otp').send({ phone: '+919876543210' });
    const res = await request(ctx.app)
        .post('/api/verify-otp')
        .send({ phone: '+919999999999', otp: lastOtp, hash: sent.body.hash });
    expect(res.status).toBe(400);
});

test('full flow: verify, me, refresh rotates, logout', async () => {
    const { res } = await login();
    expect(res.status).toBe(200);
    expect(res.body.user.activated).toBe(false);
    expect(res.body.accessToken).toBeUndefined();
    const setCookie = res.headers['set-cookie'].join(' ');
    expect(setCookie).toMatch(/accessToken=.*HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);

    const cookie = cookiesOf(res);
    const me = await request(ctx.app).get('/api/me').set('Cookie', cookie);
    expect(me.status).toBe(200);

    const refreshed = await request(ctx.app).get('/api/refresh').set('Cookie', cookie);
    expect(refreshed.status).toBe(200);
    const newCookie = cookiesOf(refreshed);

    // The old refresh token is spent once rotated.
    expect((await request(ctx.app).get('/api/refresh').set('Cookie', cookie)).status).toBe(401);
    expect((await request(ctx.app).get('/api/refresh').set('Cookie', newCookie)).status).toBe(200);
});

test('two devices keep separate sessions', async () => {
    const a = cookiesOf((await login()).res);
    const b = cookiesOf((await login()).res);
    const ra = await request(ctx.app).get('/api/refresh').set('Cookie', a);
    const rb = await request(ctx.app).get('/api/refresh').set('Cookie', b);
    expect(ra.status).toBe(200);
    expect(rb.status).toBe(200);
});

test('logout removes the refresh token', async () => {
    const cookie = cookiesOf((await login()).res);
    const out = await request(ctx.app).post('/api/logout').set('Cookie', cookie);
    expect(out.status).toBe(200);
    expect(out.body.auth).toBe(false);
    expect((await request(ctx.app).get('/api/refresh').set('Cookie', cookie)).status).toBe(401);
});

test('email login works the same way', async () => {
    const sent = await request(ctx.app).post('/api/send-otp').send({ email: 'Someone@Example.com' });
    expect(sent.status).toBe(200);
    const res = await request(ctx.app)
        .post('/api/verify-otp')
        .send({ email: 'someone@example.com', otp: lastOtp, hash: sent.body.hash });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('someone@example.com');
});

test('refresh without a cookie is 401, not a crash', async () => {
    expect((await request(ctx.app).get('/api/refresh')).status).toBe(401);
});

test('health check reports the database', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe(true);
});
