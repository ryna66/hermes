package in.sih.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

class EmailIdentityMigrationTest {
    @Test void v12PhoneAccountsAndTheirWorkflowRelationshipsSurviveUpgrade() throws Exception {
        boolean postgres = System.getenv("EMAIL_TEST_POSTGRES") != null;
        var config = Flyway.configure().defaultSchema("email_identity_upgrade");
        if (postgres) config.dataSource(System.getenv("DB_URL"), System.getenv("DB_USERNAME"), System.getenv("DB_PASSWORD"));
        else config.dataSource("jdbc:h2:mem:email_upgrade;MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", "");

        UUID citizen = UUID.randomUUID();
        UUID author = UUID.randomUUID();
        UUID university = UUID.randomUUID();
        UUID company = UUID.randomUUID();
        UUID challenge = UUID.randomUUID();
        UUID project = UUID.randomUUID();
        UUID pledge = UUID.randomUUID();
        Flyway baseline = config.target("12").load();
        baseline.migrate();
        try (var connection = baseline.getConfiguration().getDataSource().getConnection()) {
            connection.setSchema("email_identity_upgrade");
            var jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            for (UUID id : new UUID[]{university, company}) {
                jdbc.update("INSERT INTO organization (id, created_at, updated_at, name, type, description, address, latitude, longitude) "
                        + "VALUES (?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'Fixture', ?, 'Fixture description', 'Gumla', 23, 84)",
                        id, id.equals(university) ? "UNIVERSITY" : "INDUSTRY");
            }
            jdbc.update("INSERT INTO app_user (id, created_at, updated_at, name, phone, role, organization_id, active) "
                    + "VALUES (?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'Citizen', '9000040000', 'CITIZEN', NULL, TRUE), "
                    + "(?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'Sponsor', '9000040001', 'INDUSTRY', ?, TRUE)", citizen, author, company);
            jdbc.update("INSERT INTO challenge (id, created_at, updated_at, submitted_by_id, title, description, latitude, longitude, "
                    + "status, moderation_required, assigned_university_id, version) VALUES (?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?, "
                    + "'Existing report', 'Fixture report', 23, 84, 'INDUSTRY_CONNECTED', FALSE, ?, 0)", challenge, citizen, university);
            jdbc.update("INSERT INTO project (id, created_at, updated_at, challenge_id, university_id, title, proposal_text, version) "
                    + "VALUES (?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?, ?, 'Existing project', 'Proposal', 0)", project, challenge, university);
            jdbc.update("INSERT INTO pledge (id, created_at, project_id, industry_organization_id, created_by_id, support_type, description) "
                    + "VALUES (?, CURRENT_TIMESTAMP, ?, ?, ?, 'MENTORSHIP', 'Existing support')", pledge, project, company, author);
        }

        Flyway upgraded = config.target("14").load();
        assertThat(upgraded.migrate().migrationsExecuted).isEqualTo(2);
        try (var connection = upgraded.getConfiguration().getDataSource().getConnection()) {
            connection.setSchema("email_identity_upgrade");
            var jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            assertThat(jdbc.queryForObject("SELECT phone FROM app_user WHERE id = ?", String.class, citizen)).isEqualTo("9000040000");
            assertThat(jdbc.queryForObject("SELECT credential_version FROM app_user WHERE id = ?", Integer.class, citizen)).isZero();
            assertThat(jdbc.queryForObject("SELECT email FROM app_user WHERE id = ?", String.class, author)).isNull();
            assertThat(jdbc.queryForObject("SELECT submitted_by_id FROM challenge WHERE id = ?", UUID.class, challenge)).isEqualTo(citizen);
            assertThat(jdbc.queryForObject("SELECT university_id FROM project WHERE id = ?", UUID.class, project)).isEqualTo(university);
            assertThat(jdbc.queryForObject("SELECT created_by_id FROM pledge WHERE id = ?", UUID.class, pledge)).isEqualTo(author);
        }
    }
}
