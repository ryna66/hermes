CREATE INDEX idx_challenge_overdue ON challenge(status, assignment_response, reassignment_required, response_deadline);
CREATE INDEX idx_challenge_model_lat ON challenge(embedding_model, latitude);
CREATE INDEX idx_event_challenge_time ON challenge_event(challenge_id, created_at, id);
CREATE INDEX idx_milestone_project ON milestone(project_id);
CREATE INDEX idx_project_created ON project(created_at, id);
