const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
require('dotenv').config({ quiet: true });

process.env.NODE_ENV = 'test';
process.env.API_LIMIT_PER_MINUTE = '600';
process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('Performance test requires rentnest_test');

const app = require('../../backend/src/app');
const pool = require('../../backend/src/config/db');
const migrate = require('../../scripts/migrate');

let server;
let base;

before(async () => {
    await migrate();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api';
});

after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
});

test('bounded loopback read workload completes with zero errors and low p95 latency', async () => {
    const timings = [];
    const requests = 45;
    for (let batch = 0; batch < 3; batch++) {
        const batchResults = await Promise.all(
            Array.from({ length: requests / 3 }, async (_v, i) => {
                const start = performance.now();
                const endpoint = i % 3 === 0 ? '/health' : i % 3 === 1 ? '/ready' : '/properties';
                const response = await fetch(base + endpoint);
                await response.arrayBuffer();
                timings.push(performance.now() - start);
                return response.status;
            })
        );
        assert.ok(batchResults.every(status => status === 200));
    }
    timings.sort((a, b) => a - b);
    const p95 = timings[Math.floor(timings.length * 0.95)];
    assert.ok(p95 < 500, `Expected local p95 latency < 500ms, got ${p95.toFixed(1)}ms`);
});
