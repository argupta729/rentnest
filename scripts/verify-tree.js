const { execFileSync } = require('node:child_process');

const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0');
const forbidden = paths.filter(file => (
    /(^|\/)(node_modules|\.rentnest-runtime|mysql-data|dist|dist-ssr|playwright-report|test-results|backups|uploads|coverage)(\/|$)/.test(file) ||
    (/(^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith('.env.example')) ||
    (/\.sql$/i.test(file) && file !== 'database/init-test.sql' && !/^database\/migrations\/\d{3}_[a-z0-9_]+\.sql$/.test(file)) ||
    /\.(sql\.gz|sqlite3?|dump|ibd|pem|key)$/i.test(file)
));
if (forbidden.length) {
    console.error('Forbidden tracked paths:\n' + forbidden.join('\n'));
    process.exitCode = 1;
} else {
    console.log('No local credentials, database dumps, runtime files, or installed packages are tracked.');
}
