const { createServer } = require('node:http');
const app = require('./app');
const pool = require('./config/db');
const { host, port } = require('./config/env');

const server = createServer({ requestTimeout: 30000, headersTimeout: 10000, keepAliveTimeout: 5000,
    connectionsCheckingInterval: 5000 }, app);
server.listen(port, host, () => {
    console.log('RentNest API listening on port ' + port);
});

function shutdown() {
    server.close(() => {
        pool.end().catch(error => {
            console.error('Database shutdown failed:', error.code || 'UNKNOWN');
            process.exitCode = 1;
        });
    });
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
