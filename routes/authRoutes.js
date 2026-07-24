const express = require('express');
const router = express.Router();
const { register, login } = require('../controllers/authController');

// Jab koi '/register' par POST request bhejega, toh controller ka register function chalega
router.post('/register', register);

// Jab koi '/login' par POST request bhejega, toh controller ka login function chalega
router.post('/login', login);

module.exports = router;