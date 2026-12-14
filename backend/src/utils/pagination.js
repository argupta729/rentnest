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

module.exports = { positiveId, pageNumber, pageResult, pageOffset, perPage };
