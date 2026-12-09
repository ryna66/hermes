ALTER TABLE challenge ADD COLUMN audio_public BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE challenge ADD COLUMN publication_hidden BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE challenge ADD COLUMN audio_hidden BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE challenge ADD COLUMN transcript_hidden BOOLEAN DEFAULT FALSE NOT NULL;

CREATE TABLE challenge_publication_entry (
    id UUID PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    challenge_id UUID NOT NULL REFERENCES challenge(id),
    request_type VARCHAR(20),
    explanation VARCHAR(2000),
    decision VARCHAR(20),
    reason VARCHAR(2000),
    reviewed_by_id UUID REFERENCES app_user(id),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    CHECK ((request_type IS NULL AND explanation IS NULL AND decision IS NOT NULL) OR
           (request_type IS NOT NULL AND explanation IS NOT NULL)),
    CHECK ((decision IS NULL AND reason IS NULL AND reviewed_by_id IS NULL AND reviewed_at IS NULL) OR
           (decision IS NOT NULL AND reason IS NOT NULL AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX ix_publication_history ON challenge_publication_entry(challenge_id, reviewed_at, created_at, id);
