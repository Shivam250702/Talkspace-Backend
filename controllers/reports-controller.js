const mongoose = require('mongoose');
const ReportModel = require('../models/report-model');
const userService = require('../services/user-service');
const HttpError = require('../utils/http-error');
const logger = require('../utils/logger');

class ReportsController {
    async create(req, res) {
        const { userId, roomId, reason, details = '' } = req.body;
        if (userId === String(req.user._id)) throw new HttpError(400, 'You cannot report yourself');
        if (!mongoose.isValidObjectId(userId) || !(await userService.findById(userId))) {
            throw new HttpError(404, 'User not found');
        }
        // One open report per person, per target, per room is enough.
        const existing = await ReportModel.findOne({ reporter: req.user._id, target: userId, roomId: roomId || null, status: 'open' });
        if (existing) return res.status(200).json({ ok: true, id: String(existing._id) });

        const report = await ReportModel.create({ reporter: req.user._id, target: userId, roomId: roomId || null, reason, details });
        logger.warn({ reportId: String(report._id), target: userId, reason }, 'User reported');
        return res.status(201).json({ ok: true, id: String(report._id) });
    }
}

module.exports = new ReportsController();
