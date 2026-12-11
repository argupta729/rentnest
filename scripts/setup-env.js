const { randomBytes } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');

const filename = '.env';
const values = Object.fromEntries(
  ['DB_PASSWORD', 'MYSQL_ROOT_PASSWORD', 'JWT_SECRET', 'DEMO_PASSWORD']
    .map(key => [key, randomBytes(32).toString('hex')])
);
const template = readFileSync('.env.example', 'utf8');
const options = { mode: 0o600, flag: process.argv.includes('--rotate-local') ? 'w' : 'wx' };
try {
  writeFileSync(filename, template.replace(/^(\w+)=$/gm, (line, key) => (
    values[key] ? key + '=' + values[key] : line
  )), options);
  require('node:fs').chmodSync(filename, 0o600);
  console.log('RentNest local environment created.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('The local environment already exists.');
}
