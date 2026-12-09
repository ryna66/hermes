package in.sih.platform.matching;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

public abstract class MatchingTestDatabase {
    @DynamicPropertySource static void database(DynamicPropertyRegistry props) {
        String url=System.getenv("WORKFLOW_PG_URL");
        if (url!=null) {
            if(!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/sih_workflow_test"))
                throw new IllegalArgumentException("Use the disposable PostgreSQL workflow runner");
            props.add("spring.datasource.url",()->url);
            props.add("spring.datasource.username",()->"postgres");
            props.add("spring.datasource.password",()->System.getenv("POSTGRES_PASSWORD"));
            props.add("spring.datasource.driver-class-name",()->"org.postgresql.Driver");
        }
    }
}
