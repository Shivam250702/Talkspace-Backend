const UserDto = require('./user-dto');

class RoomDto {
    constructor(room, { totalPeople = 0, includeInviteCode = false } = {}) {
        this.id = String(room._id);
        this.topic = room.topic;
        this.roomType = room.roomType;
        this.status = room.status;
        this.ownerId = String(room.ownerId?._id || room.ownerId);
        // Populated speakers become public user objects; bare ids stay ids.
        this.speakers = (room.speakers || []).map((s) =>
            s && s.name !== undefined ? UserDto.public(s) : { id: String(s) }
        );
        this.totalPeople = totalPeople;
        this.createdAt = room.createdAt;
        if (includeInviteCode && room.inviteCode) {
            this.inviteCode = room.inviteCode;
        }
    }
}

module.exports = RoomDto;
