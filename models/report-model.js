const mongoose = require('mongoose');

const Schema = mongoose.Schema;

const REPORT_REASONS = ['harassment', 'hate', 'spam', 'impersonation', 'other'];

// A user's report about another user, for a moderator to review.
const reportSchema = new Schema(
    {
        reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        target: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        roomId: { type: Schema.Types.ObjectId, ref: 'Room' },
        reason: { type: String, enum: REPORT_REASONS, required: true },
        details: { type: String, trim: true, maxlength: 500, default: '' },
        status: { type: String, enum: ['open', 'reviewed'], default: 'open', index: true },
    },
    { timestamps: true }
);

const ReportModel = mongoose.model('Report', reportSchema, 'reports');
ReportModel.REPORT_REASONS = REPORT_REASONS;

module.exports = ReportModel;
