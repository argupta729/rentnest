const express = require('express');
const router = express.Router();
const { getAllProperties, addProperty } = require('../controllers/propertyController');

// GET request: Saari properties laane ke liye
router.get('/', getAllProperties);

// POST request: Nayi property daalne ke liye
router.post('/', addProperty);

module.exports = router;