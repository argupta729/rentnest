const db = require('../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// 1. SIGNUP LOGIC
exports.register = async (req, res) => {
    try {
        const { name, email, password, role } = req.body;

        // Password ko encrypt (hash) karna
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Database mein insert karna
        const sql = "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)";
        await db.query(sql, [name, email, hashedPassword, role || 'tenant']);

        res.status(201).json({ success: true, message: "User registered successfully!" });
    } catch (error) {
        res.status(500).json({ success: false, message: "Email already exists or server error." });
    }
};

// 2. LOGIN LOGIC
exports.login = async (req, res) => {
    try {
        const { email, password } = req.body;

        // Check karna ki user exist karta hai ya nahi
        const [users] = await db.query("SELECT * FROM users WHERE email = ?", [email]);
        if (users.length === 0) {
            return res.status(400).json({ success: false, message: "Invalid email or password" });
        }

        const user = users[0];

        // Password match karna (purane plain text password ke liye fallback aur naye hashed ke liye bcrypt)
        // Note: Hum yahan assume kar rahe hain ki naye passwords hashed hain.
        const isMatch = await bcrypt.compare(password, user.password);
        
        if (!isMatch) {
            return res.status(400).json({ success: false, message: "Invalid email or password" });
        }

        // JWT Token Generate karna (Isme user ki ID aur Role chupa hota hai)
        const token = jwt.sign(
            { id: user.id, role: user.role }, 
            process.env.JWT_SECRET, 
            { expiresIn: '1d' } // Token 1 din mein expire ho jayega
        );

        res.json({ 
            success: true, 
            message: "Logged in successfully!",
            token: token,
            user: { id: user.id, name: user.name, email: user.email, role: user.role }
        });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};