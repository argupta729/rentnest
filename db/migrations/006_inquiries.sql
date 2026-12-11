CREATE TABLE IF NOT EXISTS inquiries (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    property_id INT UNSIGNED NOT NULL,
    tenant_id INT UNSIGNED NOT NULL,
    message VARCHAR(1000) NOT NULL,
    reply VARCHAR(1000),
    replied_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT inquiry_property_fk FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE,
    CONSTRAINT inquiry_tenant_fk FOREIGN KEY (tenant_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT inquiry_message_length CHECK (CHAR_LENGTH(TRIM(message)) >= 10),
    CONSTRAINT inquiry_reply_status CHECK (
        (reply IS NULL AND replied_at IS NULL) OR
        (reply IS NOT NULL AND replied_at IS NOT NULL AND CHAR_LENGTH(TRIM(reply)) >= 10)
    ),
    UNIQUE KEY inquiry_property_tenant (property_id, tenant_id),
    INDEX inquiry_tenant_history (tenant_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
