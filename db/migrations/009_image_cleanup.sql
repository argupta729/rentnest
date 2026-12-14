CREATE TABLE IF NOT EXISTS property_image_cleanup (
    storage_key CHAR(41) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    delete_after DATETIME NOT NULL,
    INDEX due_image_cleanup (delete_after)
) ENGINE=InnoDB
