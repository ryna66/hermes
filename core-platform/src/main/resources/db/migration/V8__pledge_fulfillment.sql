ALTER TABLE pledge ADD COLUMN quantity NUMERIC(19,2);
ALTER TABLE pledge ADD COLUMN unit VARCHAR(80);
ALTER TABLE pledge ADD CONSTRAINT pledge_measure CHECK ((quantity IS NULL AND unit IS NULL) OR (quantity > 0 AND unit IS NOT NULL));
CREATE TABLE pledge_entry (
    id UUID PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    pledge_id UUID NOT NULL REFERENCES pledge(id),
    delivery_id UUID REFERENCES pledge_entry(id),
    actor_id UUID NOT NULL REFERENCES app_user(id),
    submission_key UUID NOT NULL,
    entry_value NUMERIC(19,2) NOT NULL CHECK (entry_value > 0),
    UNIQUE (pledge_id, submission_key)
);
CREATE INDEX entry_pledge ON pledge_entry(pledge_id);
CREATE INDEX entry_delivery ON pledge_entry(delivery_id);
