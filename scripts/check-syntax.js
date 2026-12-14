const { spawnSync } = require('node:child_process');
const { readdirSync, statSync } = require('node:fs');
const path = require('node:path');

function collectJsFiles(directory) {
    const results = [];
    for (const entry of readdirSync(directory)) {
        const fullPath = path.join(directory, entry);
        if (statSync(fullPath).isDirectory()) {
            results.push(...collectJsFiles(fullPath));
        } else if (entry.endsWith('.js')) {
            results.push(fullPath);
        }
    }
    return results;
}

const roots = ['backend/src', 'database/seeds', 'scripts', 'tests'];
const files = [
    'playwright.config.js',
    ...roots.flatMap(collectJsFiles),
];
for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status || 1);
}
