CREATE TABLE challenge_follow_up (
    id UUID PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    challenge_id UUID NOT NULL REFERENCES challenge(id),
    explanation VARCHAR(5000) NOT NULL,
    submission_key UUID NOT NULL,
    review_note VARCHAR(5000),
    reviewed_by_id UUID REFERENCES app_user(id),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    UNIQUE (challenge_id, submission_key),
    CONSTRAINT ck_follow_up_review CHECK (
        (review_note IS NULL AND reviewed_by_id IS NULL AND reviewed_at IS NULL) OR
        (review_note IS NOT NULL AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL)
    )
);
CREATE INDEX ix_follow_up_history ON challenge_follow_up(challenge_id, created_at, id);
CREATE INDEX ix_follow_up_pending ON challenge_follow_up(reviewed_at, created_at, id);
