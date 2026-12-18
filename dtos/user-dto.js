class UserDto {
    constructor(user) {
        this.id = String(user._id);
        this.phone = user.phone || null;
        this.email = user.email || null;
        this.name = user.name || null;
        // The model getter turns the stored path into a full URL.
        this.avatar = user.avatar || null;
        this.bio = user.bio || '';
        this.activated = Boolean(user.activated);
        this.createdAt = user.createdAt;
    }
}

// The public face of a user: what other people in a room may see.
UserDto.public = (user) => ({
    id: String(user._id),
    name: user.name || null,
    avatar: user.avatar || null,
});

// A profile page: public fields plus bio and follow counts. Never phone or email.
UserDto.profile = (user, extra = {}) => ({
    ...UserDto.public(user),
    bio: user.bio || '',
    createdAt: user.createdAt,
    ...extra,
});

module.exports = UserDto;
