const mongoose = require('mongoose');
const userService = require('../services/user-service');
const socialService = require('../services/social-service');
const roomService = require('../services/room-service');
const { saveAvatar } = require('../services/avatar-service');
const UserDto = require('../dtos/user-dto');
const RoomDto = require('../dtos/room-dto');
const presence = require('../socket/presence');
const HttpError = require('../utils/http-error');

async function loadTarget(req) {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) throw new HttpError(404, 'User not found');
    const user = await userService.findById(userId);
    if (!user || !user.activated) throw new HttpError(404, 'User not found');
    return user;
}

function assertNotSelf(req, user, message) {
    if (String(user._id) === String(req.user._id)) throw new HttpError(400, message);
}

class UsersController {
    async show(req, res) {
        const me = String(req.user._id);
        const user = await loadTarget(req);
        const id = String(user._id);
        const isMe = id === me;

        // Someone who blocked you looks like they do not exist.
        if (!isMe && (await socialService.hasBlocked(id, me))) throw new HttpError(404, 'User not found');

        const [counts, isFollowing, followsYou, blocked, liveRooms] = await Promise.all([
            socialService.counts(id),
            isMe ? false : socialService.isFollowing(me, id),
            isMe ? false : socialService.isFollowing(id, me),
            isMe ? false : socialService.hasBlocked(me, id),
            roomService.listLiveFor(id),
        ]);

        res.json(
            UserDto.profile(user, {
                ...counts,
                isMe,
                isFollowing,
                followsYou,
                blocked,
                liveRooms: liveRooms.map((r) => new RoomDto(r, { totalPeople: presence.count(String(r._id)) })),
            })
        );
    }

    async updateMe(req, res) {
        const user = await userService.findById(req.user._id);
        if (!user) throw new HttpError(404, 'User not found');
        const { name, bio, avatar } = req.body;
        if (name !== undefined) user.name = name;
        if (bio !== undefined) user.bio = bio;
        if (avatar) user.avatar = await saveAvatar(avatar);
        await user.save();
        res.json({ user: new UserDto(user), auth: true });
    }

    async follow(req, res) {
        const user = await loadTarget(req);
        assertNotSelf(req, user, 'You cannot follow yourself');
        if (await socialService.blockedEitherWay(req.user._id, user._id)) {
            throw new HttpError(403, 'You cannot follow this person');
        }
        await socialService.follow(req.user._id, user._id);
        res.json({ ok: true, isFollowing: true, ...(await socialService.counts(String(user._id))) });
    }

    async unfollow(req, res) {
        const user = await loadTarget(req);
        await socialService.unfollow(req.user._id, user._id);
        res.json({ ok: true, isFollowing: false, ...(await socialService.counts(String(user._id))) });
    }

    async followers(req, res) {
        const user = await loadTarget(req);
        const rows = await socialService.listFollowers(user._id);
        res.json(rows.filter((r) => r.follower).map((r) => UserDto.profile(r.follower)));
    }

    async following(req, res) {
        const user = await loadTarget(req);
        const rows = await socialService.listFollowing(user._id);
        res.json(rows.filter((r) => r.following).map((r) => UserDto.profile(r.following)));
    }

    async block(req, res) {
        const user = await loadTarget(req);
        assertNotSelf(req, user, 'You cannot block yourself');
        await socialService.block(req.user._id, user._id);
        res.json({ ok: true, blocked: true });
    }

    async unblock(req, res) {
        const user = await loadTarget(req);
        await socialService.unblock(req.user._id, user._id);
        res.json({ ok: true, blocked: false });
    }

    async blocked(req, res) {
        const rows = await socialService.listBlocked(req.user._id);
        res.json(rows.filter((r) => r.blocked).map((r) => UserDto.public(r.blocked)));
    }
}

module.exports = new UsersController();
