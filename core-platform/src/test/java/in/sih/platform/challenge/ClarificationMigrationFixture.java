package in.sih.platform.challenge;

import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;

@TestConfiguration
public class ClarificationMigrationFixture {
    static final UUID CITIZEN=UUID.fromString("00000000-0000-0000-0000-000000000027");
    static final UUID REPORT=UUID.fromString("00000000-0000-0000-0000-000000000028");
    @Bean FlywayMigrationStrategy clarificationUpgrade() {
        return flyway->{
            if(flyway.info().current()==null) {
                Flyway.configure().configuration(flyway.getConfiguration()).target("5").load().migrate();
                var sql=new JdbcTemplate(flyway.getConfiguration().getDataSource());
                sql.update("INSERT INTO app_user (id,created_at,updated_at,name,phone,role,active) VALUES (?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?,?,?,true)",CITIZEN,"V5 citizen","8000000027","CITIZEN");
                sql.update("INSERT INTO challenge (id,created_at,updated_at,submitted_by_id,title,description,latitude,longitude,status,moderation_required,version) VALUES (?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?,?,?,?,?,?,true,0)",REPORT,CITIZEN,"V5 report","Existing description",23.0,84.0,"SUBMITTED");
            }
            flyway.migrate();
        };
    }
}
