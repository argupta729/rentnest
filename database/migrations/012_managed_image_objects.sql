CREATE TABLE IF NOT EXISTS managed_image_objects (
    storage_key CHAR(41) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    bytes INT UNSIGNED NOT NULL,
    CHECK (bytes BETWEEN 1 AND 4194304)
) ENGINE=InnoDB
