const UserDto = require('./user-dto');

const idOf = (v) => String(v?._id || v);

class RoomDto {
    /**
     * @param room a Room document (speakers may be populated)
     * @param opts.totalPeople how many people are in it right now
     * @param opts.includeInviteCode only for the owner
     * @param opts.viewerId the user asking, to fill `subscribed`
     * @param opts.followingIds Set of user ids the viewer follows, to fill `fromFollowing`
     */
    constructor(room, { totalPeople = 0, includeInviteCode = false, viewerId = null, followingIds = null } = {}) {
        this.id = String(room._id);
        this.topic = room.topic;
        this.description = room.description || '';
        this.roomType = room.roomType;
        this.status = room.status;
        this.ownerId = idOf(room.ownerId);
        if (room.ownerId && room.ownerId.name !== undefined) {
            this.owner = UserDto.public(room.ownerId);
        }
        // Populated speakers become public user objects; bare ids stay ids.
        this.speakers = (room.speakers || []).map((s) =>
            s && s.name !== undefined ? UserDto.public(s) : { id: String(s) }
        );
        this.cohosts = (room.cohosts || []).map(idOf);
        this.links = (room.links || []).map((l) => ({ id: String(l._id), title: l.title, url: l.url }));
        this.totalPeople = totalPeople;
        this.createdAt = room.createdAt;
        this.startedAt = room.startedAt || null;
        this.scheduledFor = room.scheduledFor || null;
        this.subscriberCount = (room.subscribers || []).length;
        if (viewerId) {
            this.subscribed = (room.subscribers || []).some((s) => idOf(s) === String(viewerId));
        }
        if (followingIds) {
            this.fromFollowing =
                followingIds.has(this.ownerId) || this.speakers.some((s) => followingIds.has(s.id));
        }
        if (includeInviteCode && room.inviteCode) {
            this.inviteCode = room.inviteCode;
        }
    }
}

module.exports = RoomDto;
