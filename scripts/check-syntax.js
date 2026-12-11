const { spawnSync } = require('node:child_process');
const { readdirSync } = require('node:fs');
const path = require('node:path');

const folders = ['config', 'controllers', 'lib', 'middleware', 'routes', 'scripts', 'test'];
const files = [
    'app.js', 'server.js', 'playwright.config.js',
    ...folders.flatMap(folder => readdirSync(folder)
        .filter(name => name.endsWith('.js')).map(name => path.join(folder, name))),
];
for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status || 1);
}
