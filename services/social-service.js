const FollowModel = require('../models/follow-model');
const BlockModel = require('../models/block-model');

const ids = (rows, field) => rows.map((r) => String(r[field]));

class SocialService {
    async follow(follower, following) {
        await FollowModel.updateOne({ follower, following }, { $setOnInsert: { follower, following } }, { upsert: true });
    }

    unfollow(follower, following) {
        return FollowModel.deleteOne({ follower, following });
    }

    async isFollowing(follower, following) {
        return Boolean(await FollowModel.exists({ follower, following }));
    }

    async counts(userId) {
        const [followers, following] = await Promise.all([
            FollowModel.countDocuments({ following: userId }),
            FollowModel.countDocuments({ follower: userId }),
        ]);
        return { followers, following };
    }

    async followingIds(userId) {
        return new Set(ids(await FollowModel.find({ follower: userId }, 'following').lean(), 'following'));
    }

    async followerIds(userId) {
        return ids(await FollowModel.find({ following: userId }, 'follower').lean(), 'follower');
    }

    // People who follow userId (or whom userId follows), newest first, with users populated.
    listFollowers(userId, limit = 100) {
        return FollowModel.find({ following: userId })
            .sort({ createdAt: -1 })
            .limit(limit)
            .populate('follower', 'name avatar bio')
            .exec();
    }

    listFollowing(userId, limit = 100) {
        return FollowModel.find({ follower: userId })
            .sort({ createdAt: -1 })
            .limit(limit)
            .populate('following', 'name avatar bio')
            .exec();
    }

    // Blocking also removes any follow between the two people, both ways.
    async block(blocker, blocked) {
        await BlockModel.updateOne({ blocker, blocked }, { $setOnInsert: { blocker, blocked } }, { upsert: true });
        await FollowModel.deleteMany({
            $or: [
                { follower: blocker, following: blocked },
                { follower: blocked, following: blocker },
            ],
        });
    }

    unblock(blocker, blocked) {
        return BlockModel.deleteOne({ blocker, blocked });
    }

    async hasBlocked(blocker, blocked) {
        return Boolean(await BlockModel.exists({ blocker, blocked }));
    }

    // Either person blocked the other.
    async blockedEitherWay(a, b) {
        return Boolean(
            await BlockModel.exists({
                $or: [
                    { blocker: a, blocked: b },
                    { blocker: b, blocked: a },
                ],
            })
        );
    }

    async blockedIds(blocker) {
        return ids(await BlockModel.find({ blocker }, 'blocked').lean(), 'blocked');
    }

    // Everyone this user must not see: people they blocked and people who blocked them.
    async hiddenIds(userId) {
        const rows = await BlockModel.find({ $or: [{ blocker: userId }, { blocked: userId }] }).lean();
        return new Set(rows.map((r) => (String(r.blocker) === String(userId) ? String(r.blocked) : String(r.blocker))));
    }

    listBlocked(blocker) {
        return BlockModel.find({ blocker }).sort({ createdAt: -1 }).populate('blocked', 'name avatar').exec();
    }
}

module.exports = new SocialService();
