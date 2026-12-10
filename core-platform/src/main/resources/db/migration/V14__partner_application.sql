CREATE TABLE partner_application (
    id UUID PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    role VARCHAR(20) NOT NULL,
    organization_name VARCHAR(200) NOT NULL,
    job_title VARCHAR(120) NOT NULL,
    email VARCHAR(254) NOT NULL,
    reference_digest VARCHAR(64) NOT NULL UNIQUE,
    status VARCHAR(20) NOT NULL,
    submitted_at TIMESTAMP WITH TIME ZONE NOT NULL,
    decided_by_id UUID REFERENCES app_user(id),
    decided_at TIMESTAMP WITH TIME ZONE,
    applicant_message VARCHAR(1000),
    verification_note VARCHAR(1000),
    organization_id UUID REFERENCES organization(id),
    account_id UUID REFERENCES app_user(id)
);
CREATE INDEX ix_partner_application_queue ON partner_application(status, submitted_at, id);
