CREATE TABLE challenge_clarification (
    id UUID PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    challenge_id UUID NOT NULL REFERENCES challenge(id),
    asked_by_id UUID NOT NULL REFERENCES app_user(id),
    question VARCHAR(2000) NOT NULL,
    reply VARCHAR(5000),
    replied_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_clarification_reply CHECK (
        (reply IS NULL AND replied_at IS NULL) OR (reply IS NOT NULL AND replied_at IS NOT NULL)
    )
);
CREATE INDEX ix_clarification_history ON challenge_clarification(challenge_id, created_at, id);
