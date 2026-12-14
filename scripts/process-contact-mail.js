const pool = require('../backend/src/config/db');
const { processDueOutbox } = require('../backend/src/services/contactOutbox');

async function run() {
    const summary = await processDueOutbox({ limit: 25 });
    console.log(JSON.stringify(summary));
    if (summary.failed || summary.errorCode) process.exitCode = 1;
}

run().catch(error => {
    console.error('Contact email processing failed:', error.code || error.name || 'UNKNOWN');
    process.exitCode = 1;
}).finally(() => pool.end());
