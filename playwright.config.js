const { defineConfig } = require('@playwright/test');
require('dotenv').config({ quiet: true });

process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('Browser tests require the RentNest test database');

const apiPort = Number(process.env.RENTNEST_E2E_API_PORT || 5002);
const webPort = Number(process.env.RENTNEST_E2E_WEB_PORT || 5174);
const baseURL = 'http://127.0.0.1:' + webPort;

module.exports = defineConfig({
    testDir: 'tests/e2e',
    testMatch: '**/*.e2e.js',
    workers: 1,
    timeout: 45000,
    reporter: 'list',
    use: {
        baseURL,
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
        trace: 'retain-on-failure',
    },
    webServer: [
        {
            command: 'npm run migrate && npm start',
            url: 'http://127.0.0.1:' + apiPort + '/api/ready',
            reuseExistingServer: false,
            env: {
                DB_NAME: process.env.DB_NAME, NODE_ENV: 'test', PORT: String(apiPort), APP_ORIGIN: baseURL,
                // The browser suite sends all requests from a single loopback address.
                API_LIMIT_PER_MINUTE: '600', REGISTRATION_LIMIT_PER_IP: '40', LOGIN_LIMIT_PER_IP: '40',
                CONTACT_LIMIT_PER_IP: '20',
            },
        },
        {
            command: 'npm run dev --workspace=frontend -- --port ' + webPort,
            url: baseURL,
            reuseExistingServer: false,
            env: { RENTNEST_VITE_API_PORT: String(apiPort) },
        },
    ],
});
