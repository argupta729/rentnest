const { defineConfig } = require('@playwright/test');
require('dotenv').config({ quiet: true });

process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('Browser tests require the RentNest test database');

module.exports = defineConfig({
    testDir: 'test',
    testMatch: '**/*.e2e.js',
    workers: 1,
    timeout: 45000,
    reporter: 'list',
    use: {
        baseURL: 'http://127.0.0.1:5174',
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
        trace: 'retain-on-failure',
    },
    webServer: [
        {
            command: 'npm run migrate && npm start',
            url: 'http://127.0.0.1:5002/api/ready',
            reuseExistingServer: false,
            env: { DB_NAME: process.env.DB_NAME, NODE_ENV: 'test', PORT: '5002', APP_ORIGIN: 'http://127.0.0.1:5174' },
        },
        {
            command: 'npm run dev --prefix rentnest-frontend',
            url: 'http://127.0.0.1:5174',
            reuseExistingServer: false,
        },
    ],
});
