CREATE TABLE IF NOT EXISTS property_features (
    property_id INT UNSIGNED PRIMARY KEY,
    furnishing ENUM('Furnished', 'Semi-furnished', 'Unfurnished'),
    amenities JSON NOT NULL,
    CONSTRAINT features_property_fk FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
    CONSTRAINT features_amenities_array CHECK (JSON_TYPE(amenities) = 'ARRAY'),
    INDEX features_furnishing (furnishing, property_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
