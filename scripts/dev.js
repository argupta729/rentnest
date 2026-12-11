const { spawn } = require('node:child_process');
const path = require('node:path');

const backend = spawn(process.execPath, ['--watch', 'server.js'], { stdio: 'inherit' });
const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: path.join(__dirname, '../rentnest-frontend'),
    stdio: 'inherit',
});
let stopping = false;

function stop(code) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of [backend, frontend]) {
        if (child.exitCode === null) child.kill();
    }
}

for (const child of [backend, frontend]) {
    child.once('exit', code => stop(code ?? 1));
    child.once('error', error => {
        console.error('Development process failed:', error.code || error.name);
        stop(1);
    });
}
process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
