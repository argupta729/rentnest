const perPage = 12;

function positiveId(value) {
    return typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number(value) <= 4294967295
        ? Number(value) : null;
}

function pageNumber(value) {
    const page = value === undefined ? 1 : positiveId(value);
    return page && page <= 10000 ? page : null;
}

function pageResult(data, total, page) {
    return { data, total, page, perPage };
}

function pageOffset(page) {
    return (page - 1) * perPage;
}

function boundedInt(value, min, max, label = 'Pagination value') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new RangeError(`${label} must be an integer between ${min} and ${max}.`);
    }
    return value;
}

function limitOffset(limit, offset = 0) {
    return `LIMIT ${boundedInt(limit, 1, 1000, 'Limit')} OFFSET ${boundedInt(offset, 0, 120000, 'Offset')}`;
}

module.exports = { positiveId, pageNumber, pageResult, pageOffset, perPage, boundedInt, limitOffset };
