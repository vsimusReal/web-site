CREATE TABLE pending_registrations (
    email text PRIMARY KEY,
    username varchar(32) NOT NULL,
    password_hash text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0
);

INSERT INTO pending_registrations(email, username, password_hash, code_hash, expires_at, sent_at, attempts)
SELECT lower(email), username, password_hash, email_verification_code_hash,
       email_verification_expires_at, coalesce(email_verification_sent_at, created_at), email_verification_attempts
FROM users WHERE NOT email_verified AND email_verification_code_hash IS NOT NULL
AND email_verification_expires_at > now();
