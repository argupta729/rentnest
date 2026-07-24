const express = require('express');
const cors = require('cors');
require('dotenv').config();
const db = require('./config/db'); 

// 1. Routes Import kiye
const authRoutes = require('./routes/authRoutes');
const propertyRoutes = require('./routes/propertyRoutes');

const app = express();

// 2. Middlewares
app.use(cors()); 
app.use(express.json()); 

// 3. API Endpoints (Yeh aapke backend ke main links hain)
app.use('/api/auth', authRoutes);
app.use('/api/properties', propertyRoutes);

// 4. Home API Route (Check karne ke liye ki server zinda hai)
app.route('/').get((req, res) => {
    res.json({ message: "Welcome to RentNest API Server! 🚀" });
});

// 5. Server Start
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`🚀 Server is running on http://localhost:${PORT}`);
});