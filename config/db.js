const mysql = require('mysql2');
require('dotenv').config();

// Hum 'createPool' use kar rahe hain (createConnection ki jagah)
// Pool ek sath multiple users ki requests handle karne mein better hota hai.
const pool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Promise wrapper taaki hum modern async/await use kar sakein
const promisePool = pool.promise();

// Connection test karne ke liye ek chota function
promisePool.getConnection()
    .then(connection => {
        console.log('✅ Database connected successfully!');
        connection.release();
    })
    .catch(err => {
        console.error('❌ Database connection failed:', err.message);
    });

module.exports = promisePool;