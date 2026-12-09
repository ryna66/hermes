ALTER TABLE pledge ADD COLUMN submission_key UUID;
ALTER TABLE pledge ADD CONSTRAINT pledge_submission_key UNIQUE (project_id, industry_organization_id, submission_key);
