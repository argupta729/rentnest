const fs = require('node:fs/promises');
const path = require('node:path');
const { AwsClient } = require('aws4fetch');
const { driver } = require('../config/imageConfig');
const { projectRoot } = require('../config/env');

const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/;
const directory = path.resolve(projectRoot, process.env.IMAGE_STORAGE_DIR || '.rentnest-runtime/property-images');

function pathFor(key) {
    if (!keyPattern.test(key)) throw new Error('Invalid image storage key.');
    return path.join(directory, key);
}

function s3Storage() {
    const endpoint = URL.parse(process.env.IMAGE_S3_ENDPOINT || '');
    const bucket = process.env.IMAGE_S3_BUCKET;
    const accessKeyId = process.env.IMAGE_S3_ACCESS_KEY_ID;
    const secretAccessKey = process.env.IMAGE_S3_SECRET_ACCESS_KEY;
    const region = process.env.IMAGE_S3_REGION;
    if (!endpoint || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
        endpoint.pathname !== '/' || endpoint.search || endpoint.hash ||
        !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket || '') || !accessKeyId || !secretAccessKey || !region) {
        throw new Error('Configure the private S3-compatible image bucket.');
    }
    const client = new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3', retries: 0 });
    async function request(key, method, body, maxBytes) {
        if (!keyPattern.test(key)) throw new Error('Invalid image storage key.');
        const response = await client.fetch(new URL(`/${bucket}/rentnest/${key}`, endpoint), {
            method, body, redirect: 'error', signal: AbortSignal.timeout(10000),
            headers: method === 'PUT' ? { 'Content-Type': 'image/webp' } : undefined,
        });
        if (response.status === 404 && method !== 'PUT') {
            await response.body?.cancel();
            return null;
        }
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error('Object storage rejected the request.');
        }
        if (method === 'GET') {
            const chunks = [];
            let size = 0;
            for await (const chunk of response.body) {
                size += chunk.length;
                if (size > maxBytes) throw new Error('Stored photo exceeds its byte reservation.');
                chunks.push(chunk);
            }
            return Buffer.concat(chunks, size);
        }
        await response.body?.cancel();
        return null;
    }
    return {
        put: (key, bytes) => request(key, 'PUT', bytes),
        read: (key, maxBytes) => request(key, 'GET', undefined, maxBytes),
        remove: key => request(key, 'DELETE'),
    };
}

const local = {
    async put(key, bytes) {
        await fs.mkdir(directory, { recursive: true, mode: 0o700 });
        await fs.writeFile(pathFor(key), bytes, { flag: 'wx', mode: 0o600 });
    },
    async read(key) {
        try { return await fs.readFile(pathFor(key)); }
        catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
    },
    async remove(key) { await fs.rm(pathFor(key), { force: true }); },
};

module.exports = {
    keyPattern, enabled: driver !== 'disabled',
    storage: driver === 's3' ? s3Storage() : driver === 'local' ? local : null,
};
