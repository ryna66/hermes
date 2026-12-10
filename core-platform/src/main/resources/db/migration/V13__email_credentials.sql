ALTER TABLE app_user ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE app_user ADD COLUMN email VARCHAR(254) UNIQUE;
ALTER TABLE app_user ADD COLUMN password_hash VARCHAR(255);
ALTER TABLE app_user ADD COLUMN credential_version INTEGER DEFAULT 0 NOT NULL;

CREATE TABLE email_challenge (
    id UUID PRIMARY KEY,
    user_id UUID REFERENCES app_user(id),
    email VARCHAR(254) NOT NULL,
    name VARCHAR(200),
    purpose VARCHAR(20) NOT NULL,
    digest VARCHAR(64) UNIQUE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    resend_after TIMESTAMP WITH TIME ZONE,
    generation UUID,
    attempts INTEGER NOT NULL,
    credential_version INTEGER NOT NULL
);
CREATE INDEX ix_email_challenge_account ON email_challenge(user_id, purpose);
CREATE INDEX ix_email_challenge_expiry ON email_challenge(expires_at);

CREATE TABLE identity_limit (
    bucket VARCHAR(64) PRIMARY KEY,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    hits INTEGER NOT NULL
);
CREATE INDEX ix_identity_limit_expiry ON identity_limit(expires_at);
INSERT INTO identity_limit (bucket, expires_at, hits) VALUES ('lock', CURRENT_TIMESTAMP, 0);
