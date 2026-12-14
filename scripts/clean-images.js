const pool = require('../backend/src/config/db');
const { cleanDue } = require('../backend/src/services/imageCleanup');
const { enabled } = require('../backend/src/services/imageStorage');

async function run() {
    if (!enabled) throw new Error('Image storage is disabled.');
    const result = await cleanDue();
    console.log(JSON.stringify(result));
    if (result.errors) process.exitCode = 1;
}

run().catch(error => {
    console.error(error.code || error.message);
    process.exitCode = 1;
}).finally(() => pool.end());
