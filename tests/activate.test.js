const { startTestServer, clearDb, makeUser } = require('./helpers');
const request = require('supertest');
const Jimp = require('jimp');

let ctx;
beforeAll(async () => {
    ctx = await startTestServer();
});
afterAll(() => ctx.stop());
beforeEach(clearDb);

async function pngDataUrl() {
    const img = new Jimp(300, 200, 0x3366ffff);
    return img.getBase64Async(Jimp.MIME_PNG);
}

test('activate stores a resized avatar and marks the user active', async () => {
    const { cookie } = await makeUser({ activated: false });
    const res = await request(ctx.app)
        .post('/api/activate')
        .set('Cookie', cookie)
        .send({ name: 'Asha', avatar: await pngDataUrl() });
    expect(res.status).toBe(200);
    expect(res.body.user.activated).toBe(true);
    expect(res.body.user.avatar).toMatch(/^http:\/\/localhost:5500\/storage\/.+\.png$/);
});

test('activate rejects bytes that are not an image', async () => {
    const { cookie } = await makeUser({ activated: false });
    const fake = `data:image/png;base64,${Buffer.from('not an image at all').toString('base64')}`;
    const res = await request(ctx.app).post('/api/activate').set('Cookie', cookie).send({ name: 'A', avatar: fake });
    expect(res.status).toBe(400);
});

test('activate rejects other file types and missing fields', async () => {
    const { cookie } = await makeUser({ activated: false });
    const gif = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    expect((await request(ctx.app).post('/api/activate').set('Cookie', cookie).send({ name: 'A', avatar: gif })).status).toBe(400);
    expect((await request(ctx.app).post('/api/activate').set('Cookie', cookie).send({ avatar: gif })).status).toBe(400);
});

test('activate works without a photo, leaving the default avatar', async () => {
    const { cookie } = await makeUser({ activated: false });
    const res = await request(ctx.app).post('/api/activate').set('Cookie', cookie).send({ name: 'Ravi' });
    expect(res.status).toBe(200);
    expect(res.body.user.activated).toBe(true);
    expect(res.body.user.avatar).toBeNull();
});

test('activate needs a signed-in user', async () => {
    const res = await request(ctx.app).post('/api/activate').send({ name: 'A', avatar: await pngDataUrl() });
    expect(res.status).toBe(401);
});
