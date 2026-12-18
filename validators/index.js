const { z } = require('zod');

const phone = z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{7,14}$/, 'Enter a valid phone number with country code, e.g. +919876543210');
const email = z.string().trim().toLowerCase().email('Enter a valid email address');

const identifier = z
    .object({ phone: phone.optional(), email: email.optional() })
    .refine((v) => Boolean(v.phone) !== Boolean(v.email), {
        message: 'Provide either a phone number or an email',
    });

const sendOtp = identifier;

const verifyOtp = z
    .object({
        phone: phone.optional(),
        email: email.optional(),
        otp: z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d{6}$/, 'OTP must be 6 digits')),
        hash: z.string().min(10, 'Missing OTP hash').max(200),
    })
    .refine((v) => Boolean(v.phone) !== Boolean(v.email), {
        message: 'Provide either a phone number or an email',
    });

const name = z.string().trim().min(1, 'Name is required').max(50, 'Name is too long');
const avatar = z
    .string()
    .regex(/^data:image\/(png|jpeg|jpg|webp);base64,/, 'Avatar must be a PNG, JPEG or WebP image');

// The photo is optional: without one the app shows the default avatar.
const activate = z.object({ name, avatar: avatar.optional() });

const updateMe = z
    .object({
        name: name.optional(),
        bio: z.string().trim().max(160, 'Bio must be 160 characters or fewer').optional(),
        avatar: avatar.optional(),
    })
    .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

const MAX_SCHEDULE_MS = 1000 * 60 * 60 * 24 * 30;

const createRoom = z.object({
    topic: z.string().trim().min(3, 'Topic must be at least 3 characters').max(100, 'Topic is too long'),
    description: z.string().trim().max(300, 'Description must be 300 characters or fewer').optional(),
    roomType: z.enum(['open', 'social', 'private']),
    // Empty or missing: start now. Otherwise an ISO time within the next 30 days.
    scheduledFor: z
        .union([z.literal(''), z.null(), z.string().datetime({ offset: true })])
        .optional()
        .transform((v) => (v ? new Date(v) : null))
        .refine((d) => !d || d.getTime() > Date.now() + 60 * 1000, 'Pick a time at least a minute from now')
        .refine((d) => !d || d.getTime() < Date.now() + MAX_SCHEDULE_MS, 'Pick a time within the next 30 days'),
});

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const report = z.object({
    userId: objectId,
    roomId: objectId.optional(),
    reason: z.enum(['harassment', 'hate', 'spam', 'impersonation', 'other']),
    details: z.string().trim().max(500, 'Details must be 500 characters or fewer').optional(),
});

const pushSubscribe = z.object({
    endpoint: z.string().url().max(1000),
    keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

const pushUnsubscribe = z.object({ endpoint: z.string().url().max(1000) });

// A pinned link: http(s) only, so no javascript: URLs reach other people.
const link = z.object({
    title: z.string().trim().min(1, 'Give the link a title').max(60, 'Title is too long'),
    url: z
        .string()
        .trim()
        .max(500)
        .url('Enter a full link, starting with https://')
        .refine((u) => /^https?:\/\//i.test(u), 'Only http and https links can be pinned'),
});

const listRooms = z.object({
    q: z.string().trim().max(100).optional(),
});

module.exports = { sendOtp, verifyOtp, activate, updateMe, createRoom, listRooms, report, pushSubscribe, pushUnsubscribe, link };
