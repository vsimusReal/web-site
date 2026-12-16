ALTER TABLE users
ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users
ADD COLUMN email_verification_code_hash TEXT;

ALTER TABLE users
ADD COLUMN email_verification_expires_at TIMESTAMPTZ;

ALTER TABLE users
ADD COLUMN email_verification_attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE users
ADD COLUMN email_verification_sent_at TIMESTAMPTZ;