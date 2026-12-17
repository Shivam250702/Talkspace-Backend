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

const activate = z.object({
    name: z.string().trim().min(1, 'Name is required').max(50, 'Name is too long'),
    avatar: z
        .string()
        .regex(/^data:image\/(png|jpeg|jpg|webp);base64,/, 'Avatar must be a PNG, JPEG or WebP image'),
});

const createRoom = z.object({
    topic: z.string().trim().min(3, 'Topic must be at least 3 characters').max(100, 'Topic is too long'),
    roomType: z.enum(['open', 'social', 'private']),
});

const listRooms = z.object({
    q: z.string().trim().max(100).optional(),
});

module.exports = { sendOtp, verifyOtp, activate, createRoom, listRooms };
