const mongoose = require('mongoose');

const Schema = mongoose.Schema;

const refreshSchema = new Schema(
    {
        token: { type: String, required: true, unique: true },
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        // MongoDB deletes the document once this date passes.
        expiresAt: { type: Date, required: true, index: { expires: 0 } },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model('Refresh', refreshSchema, 'tokens');
