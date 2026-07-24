const db = require('../config/db');

// 1. Saari properties fetch karne ka function (Homepage ke liye)
exports.getAllProperties = async (req, res) => {
    try {
        const [properties] = await db.query("SELECT * FROM properties ORDER BY created_at DESC");
        res.json({ success: true, count: properties.length, data: properties });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// 2. Nayi property add karne ka function (Owner Dashboard ke liye)
exports.addProperty = async (req, res) => {
    try {
        const { owner_id, title, description, rent, location, image } = req.body;
        
        const sql = "INSERT INTO properties (owner_id, title, description, rent, location, image) VALUES (?, ?, ?, ?, ?, ?)";
        await db.query(sql, [owner_id, title, description, rent, location, image || 'default.jpg']);
        
        res.status(201).json({ success: true, message: "Property added successfully!" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};