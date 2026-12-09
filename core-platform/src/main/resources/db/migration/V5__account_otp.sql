CREATE TABLE account_otp (
    user_id UUID PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    digest VARCHAR(64),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    resend_after TIMESTAMP WITH TIME ZONE NOT NULL,
    attempts INTEGER NOT NULL
);
