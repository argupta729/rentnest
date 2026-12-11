const mysql = require('mysql2/promise');
const { database } = require('./env');

module.exports = mysql.createPool({
    ...database,
    connectionLimit: 10,
    queueLimit: 30,
    connectTimeout: 5000,
    multipleStatements: false,
});
