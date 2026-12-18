const webpush = require('web-push');
const config = require('../config');
const PushSubscriptionModel = require('../models/push-subscription-model');
const logger = require('../utils/logger');
const ACTIONS = require('../actions');

const pushEnabled = Boolean(config.vapid.publicKey && config.vapid.privateKey);
if (pushEnabled) {
    webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);
}

let io = null;

/**
 * Tells users about something: an in-app notice to every open tab (over their
 * personal socket room) and a Web Push message to every subscribed browser.
 * Never throws; a failed delivery is logged and skipped.
 *
 * @param userIds array of user ids
 * @param notice { kind, title, body, url }
 */
async function notify(userIds, notice) {
    const unique = [...new Set(userIds.map(String))];
    if (!unique.length) return;

    if (io) {
        for (const id of unique) io.to(`user:${id}`).emit(ACTIONS.NOTIFICATION, notice);
    }
    if (!pushEnabled) return;

    try {
        const subs = await PushSubscriptionModel.find({ userId: { $in: unique } }).lean();
        const payload = JSON.stringify({ ...notice, url: `${config.clientUrl}${notice.url || '/rooms'}` });
        await Promise.all(
            subs.map((sub) =>
                webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 600 }).catch(async (err) => {
                    // 404/410: the browser dropped the subscription.
                    if (err.statusCode === 404 || err.statusCode === 410) {
                        await PushSubscriptionModel.deleteOne({ _id: sub._id });
                    } else {
                        logger.warn({ err: err.message, statusCode: err.statusCode }, 'push failed');
                    }
                })
            )
        );
    } catch (err) {
        logger.error({ err }, 'notify failed');
    }
}

module.exports = {
    notify,
    pushEnabled,
    setIo(server) {
        io = server;
    },
};
