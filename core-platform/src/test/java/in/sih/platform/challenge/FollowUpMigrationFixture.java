package in.sih.platform.challenge;

import in.sih.platform.user.Role;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;

@TestConfiguration
class FollowUpMigrationFixture {
    static final UUID DEPLOYED=UUID.fromString("00000000-0000-0000-0000-000000003001");
    static final UUID EVALUATED=UUID.fromString("00000000-0000-0000-0000-000000003002");
    static final UUID PROJECT=UUID.fromString("00000000-0000-0000-0000-000000003003");
    static final UUID PLEDGE=UUID.fromString("00000000-0000-0000-0000-000000003004");
    static UUID actor(Role role) { return new UUID(30,role.ordinal()+1); }
    @Bean FlywayMigrationStrategy followUpUpgrade() {
        return flyway->{
            if(flyway.info().current()==null) {
                Flyway.configure().configuration(flyway.getConfiguration()).target("8").load().migrate();
                var sql=new JdbcTemplate(flyway.getConfiguration().getDataSource());
                UUID university=new UUID(30,10),industry=new UUID(30,11),delivery=new UUID(30,12);
                for(UUID org:List.of(university,industry))sql.update("insert into organization values (?,current_timestamp,current_timestamp,?,?,'Fixture','Gumla',23,84)",org,"V8 organization",org.equals(university)?"UNIVERSITY":"INDUSTRY");
                for(Role role:Role.values())sql.update("insert into app_user (id,created_at,updated_at,name,phone,role,organization_id,active) values (?,current_timestamp,current_timestamp,?,?,?,?,true)",
                    actor(role),"V8 "+role,"800000003"+role.ordinal(),role.name(),role==Role.UNIVERSITY?university:role==Role.INDUSTRY?industry:null);
                for(UUID id:List.of(DEPLOYED,EVALUATED)) {
                    String state=id.equals(DEPLOYED)?"DEPLOYED":"IMPACT_EVALUATED";
                    sql.update("insert into challenge (id,created_at,updated_at,submitted_by_id,title,description,latitude,longitude,district,status,moderation_required,version,fixed_confirmed_at) values (?,current_timestamp,current_timestamp,?,'V8 water report','Existing description',23,84,'Gumla',?,false,0,current_timestamp)",id,actor(Role.CITIZEN),state);
                    sql.update("insert into challenge_event (id,created_at,challenge_id,from_state,to_state,actor_id,reason) values (?,current_timestamp,?,'PILOT','DEPLOYED',?,'Deployed fixture')",UUID.randomUUID(),id,actor(Role.GOVERNMENT));
                    sql.update("insert into project values (?,current_timestamp,current_timestamp,?,?,'V8 project','Existing proposal','Existing impact summary',0)",id.equals(EVALUATED)?PROJECT:UUID.randomUUID(),id,university);
                }
                sql.update("insert into pledge (id,created_at,project_id,industry_organization_id,created_by_id,support_type,amount,currency,description) values (?,current_timestamp,?,?,?,'FUNDING',100,'INR','Existing commitment')",PLEDGE,PROJECT,industry,actor(Role.INDUSTRY));
                sql.update("insert into pledge_entry values (?,current_timestamp,?,null,?,?,10)",delivery,PLEDGE,actor(Role.INDUSTRY),UUID.randomUUID());
                sql.update("insert into pledge_entry values (?,current_timestamp,?,?,?,?,7)",UUID.randomUUID(),PLEDGE,delivery,actor(Role.UNIVERSITY),UUID.randomUUID());
            }
            flyway.migrate();
        };
    }
}
