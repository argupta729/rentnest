const bcrypt = require('bcryptjs');
const pool = require('../../backend/src/config/db');

const homes = [
    ['indiranagar', 'The Courtyard House', 'Bengaluru', 'Indiranagar', 'House', 3, 1850, 68000, '/homes/courtyard.jpg', 'A quiet home with generous living spaces, warm finishes and room to work from home near Indiranagar cafés.'],
    ['bandra', 'Bandra Lightwell', 'Mumbai', 'Bandra West', 'Apartment', 2, 1080, 92000, '/homes/lightwell.jpg', 'A bright two-bedroom apartment with an open living room, a reading nook and easy access to the Bandra waterfront.'],
    ['koregaon', 'The Garden Studio', 'Pune', 'Koregaon Park', 'Studio', 1, 640, 26500, '/homes/studio.jpg', 'A compact, thoughtfully planned studio on a leafy lane with space for a desk and a full kitchen.'],
    ['whitefield', 'Maple Terrace', 'Bengaluru', 'Whitefield', 'Apartment', 2, 1220, 45500, '/homes/terrace.jpg', 'A spacious apartment with a balcony, two comfortable bedrooms and convenient access to neighbourhood shops.'],
];

const features = [
    ['indiranagar', 'Semi-furnished', ['Parking', 'Balcony', 'Pet friendly']],
    ['bandra', 'Furnished', ['Lift', 'Air conditioning', 'Security']],
    ['koregaon', 'Furnished', ['Air conditioning', 'Pet friendly']],
    ['whitefield', 'Unfurnished', ['Parking', 'Balcony', 'Lift', 'Power backup']],
];

async function seed() {
    const password = process.env.DEMO_PASSWORD;
    if (!password || process.env.NODE_ENV === 'production') {
        throw new Error('Seeding requires DEMO_PASSWORD and a non-production environment');
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        for (const [name, email, role] of [
            ['Demo Owner', 'owner@rentnest.example', 'owner'],
            ['Demo Tenant', 'tenant@rentnest.example', 'tenant'],
        ]) {
            await connection.execute(`
                INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE id = id
            `, [name, email, passwordHash, role]);
        }
        const [[owner]] = await connection.execute(
            'SELECT id, role FROM users WHERE email = ?', ['owner@rentnest.example']
        );
        if (owner.role !== 'owner') throw new Error('Demo owner email already belongs to a non-owner');
        for (const home of homes) {
            await connection.execute(`
                INSERT INTO properties
                    (owner_id, demo_key, title, city, location, property_type, bedrooms, area_sqft, rent, image, description)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id
            `, [owner.id, ...home]);
        }
        for (const [demoKey, furnishing, amenities] of features) {
            await connection.execute(`
                INSERT INTO property_features (property_id, furnishing, amenities)
                SELECT id, ?, ? FROM properties WHERE demo_key = ? AND owner_id = ?
                ON DUPLICATE KEY UPDATE property_id = property_features.property_id
            `, [furnishing, JSON.stringify(amenities), demoKey, owner.id]);
        }
        await connection.commit();
        console.log('Synthetic RentNest demo data is ready.');
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

seed().catch(error => {
    console.error('Seeding failed:', error.code || error.message);
    process.exitCode = 1;
}).finally(() => pool.end());
