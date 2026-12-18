const mongoose = require('mongoose');

const Schema = mongoose.Schema;

// A browser's Web Push subscription. One user can have several (one per browser).
const pushSubscriptionSchema = new Schema(
    {
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        endpoint: { type: String, required: true, unique: true },
        keys: {
            p256dh: { type: String, required: true },
            auth: { type: String, required: true },
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema, 'push_subscriptions');
