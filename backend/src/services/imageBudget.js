const transaction = require('./transaction');
const { managedStorage, MiB } = require('../config/abuseConfig');
const { QuotaExceeded } = require('./quotas');

// Old images lack trusted byte metadata. Charge these conservatively until removed.
const legacyImageCharge = 8 * MiB;
const maxManagedObjectBytes = 4 * MiB;

async function reserveImageObject(key, bytes) {
    await transaction(async db => {
        // Serialize size checks and staging across every web process. The other
        // writers only release reservations or move a key from queued to live.
        await db.execute("INSERT INTO resource_quotas (resource, utc_day) VALUES ('storage', UTC_DATE()) ON DUPLICATE KEY UPDATE resource = resource");
        const [[{ used }]] = await db.execute(`SELECT
            (SELECT COALESCE(SUM(bytes), 0) FROM managed_image_objects) + ? * (
                SELECT COUNT(*) FROM (
                    SELECT storage_key FROM property_images UNION SELECT storage_key FROM property_image_cleanup
                ) tracked LEFT JOIN managed_image_objects m USING (storage_key) WHERE m.storage_key IS NULL
            ) AS used`, [legacyImageCharge]);
        if (Number(used) + bytes > managedStorage) {
            throw new QuotaExceeded(3600, 'Photo storage is full. Remove unused photos or try again later.');
        }
        await db.execute('INSERT INTO managed_image_objects (storage_key, bytes) VALUES (?, ?)', [key, bytes]);
        await db.execute('INSERT INTO property_image_cleanup (storage_key, delete_after) VALUES (?, NOW() + INTERVAL 1 HOUR)', [key]);
    });
}

module.exports = { legacyImageCharge, maxManagedObjectBytes, reserveImageObject };
