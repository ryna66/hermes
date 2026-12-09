CREATE TABLE sponsor_pilot (
    id UUID PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    stage VARCHAR(40) NOT NULL,
    university_id UUID NOT NULL REFERENCES organization(id),
    sponsor_id UUID NOT NULL REFERENCES organization(id),
    faculty_id UUID REFERENCES faculty_profile(id),
    project_id UUID UNIQUE REFERENCES project(id),
    pledge_id UUID UNIQUE REFERENCES pledge(id),
    approach TEXT,
    estimate NUMERIC(19,2),
    offer NUMERIC(19,2),
    estimate_minutes INTEGER,
    proposal_minutes INTEGER
);
CREATE TABLE pilot_decision (
    pilot_id UUID NOT NULL REFERENCES sponsor_pilot(id),
    sequence_number INTEGER NOT NULL,
    action VARCHAR(40) NOT NULL,
    actor_id UUID NOT NULL REFERENCES app_user(id),
    decided_at TIMESTAMP WITH TIME ZONE NOT NULL,
    reason TEXT,
    PRIMARY KEY (pilot_id, sequence_number)
);
ALTER TABLE challenge ADD COLUMN sponsor_pilot_id UUID UNIQUE REFERENCES sponsor_pilot(id);
CREATE INDEX pilot_university ON sponsor_pilot(university_id);
CREATE INDEX pilot_sponsor ON sponsor_pilot(sponsor_id);
