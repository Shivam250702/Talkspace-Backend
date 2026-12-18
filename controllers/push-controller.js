const config = require('../config');
const PushSubscriptionModel = require('../models/push-subscription-model');
const { pushEnabled } = require('../services/notify-service');
const HttpError = require('../utils/http-error');

class PushController {
    // The browser needs the public key to subscribe. enabled=false means the
    // server has no VAPID keys, so the app hides the push option.
    key(req, res) {
        res.json({ enabled: pushEnabled, publicKey: pushEnabled ? config.vapid.publicKey : null });
    }

    async subscribe(req, res) {
        if (!pushEnabled) throw new HttpError(503, 'Push notifications are not set up on this server');
        const { endpoint, keys } = req.body;
        await PushSubscriptionModel.updateOne(
            { endpoint },
            { userId: req.user._id, endpoint, keys },
            { upsert: true }
        );
        res.status(201).json({ ok: true });
    }

    async unsubscribe(req, res) {
        await PushSubscriptionModel.deleteOne({ endpoint: req.body.endpoint, userId: req.user._id });
        res.json({ ok: true });
    }
}

module.exports = new PushController();
