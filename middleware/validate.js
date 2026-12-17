// Parses req[source] with a zod schema and replaces it with the clean value.
module.exports = (schema, source = 'body') => (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
        const issue = result.error.issues[0];
        return res.status(400).json({ message: issue?.message || 'Invalid request' });
    }
    if (source === 'query') {
        req.validatedQuery = result.data;
    } else {
        req[source] = result.data;
    }
    return next();
};
