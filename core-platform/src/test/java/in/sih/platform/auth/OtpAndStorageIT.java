package in.sih.platform.auth;

import in.sih.platform.PlatformApplication;
import in.sih.platform.ai.AiClient;
import in.sih.platform.challenge.*;
import in.sih.platform.user.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.*;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.mock;

// Run with scripts/postgres-workflow.sh durability. Only the test transport receives plaintext codes.
@ExtendWith(OutputCaptureExtension.class)
class OtpAndStorageIT {
    @TempDir Path volume;

    static class Capture implements OtpDelivery {
        final Map<String,String> codes=new ConcurrentHashMap<>();
        @Override public void send(String phone,String code) { codes.put(phone,code); }
    }

    @TestConfiguration(proxyBeanMethods=false)
    static class Fixtures {
        @Bean @Primary Capture capture() { return new Capture(); }
        @Bean @Primary AiClient fixtureAi() { return mock(AiClient.class); }
    }

    ConfigurableApplicationContext instance(boolean capture) {
        String url=System.getenv("WORKFLOW_PG_URL");
        if(url==null || !url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/sih_workflow_test"))
            throw new IllegalStateException("Use the disposable durability runner");
        var app=new SpringApplicationBuilder(PlatformApplication.class).profiles("prod");
        if(capture) app.sources(Fixtures.class);
        return app.run("--server.port=0","--spring.datasource.url="+url,"--spring.datasource.username=postgres",
                "--spring.datasource.password="+System.getenv("POSTGRES_PASSWORD"),"--auth.jwt-secret=disposable-cross-instance-test-secret",
                "--storage.upload-dir="+volume,"--logging.level.root=WARN","--logging.level.in.sih.platform.auth=INFO");
    }

    @Test void instancesShareOtpStateAndReopenPrivateFiles(CapturedOutput output) throws Exception {
        Files.setPosixFilePermissions(volume,PosixFilePermissions.fromString("rwx------"));
        String phone="9876500023", other="9876500024";
        String restartCode, raceCode;
        UUID report, citizenId;
        Path stored, storedPhoto;
        byte[] audio="RIFF1234WAVEfmt ".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        byte[] photo=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=");
        try(var a=instance(true);var b=instance(true)) {
            User citizen=new User();citizen.setPhone(phone);citizen.setName("Test citizen");
            citizen.setRole(Role.CITIZEN);citizen.setActive(true);a.getBean(UserRepository.class).save(citizen);
            citizenId=citizen.getId();
            var first=a.getBean(AuthService.class);var second=b.getBean(AuthService.class);
            assertThat(race(()->first.requestOtp(phone),()->second.requestOtp(phone))).containsExactlyInAnyOrder(200,429);
            raceCode=Optional.ofNullable(a.getBean(Capture.class).codes.get(phone)).orElseGet(()->b.getBean(Capture.class).codes.get(phone));
            assertThat(race(()->first.login(phone,raceCode),()->second.login(phone,raceCode))).containsExactlyInAnyOrder(200,401);
            String attemptsPhone="9876500026";
            first.register("Shared attempts",attemptsPhone);
            String issued=a.getBean(Capture.class).codes.get(attemptsPhone);
            String wrong=issued.equals("000000") ? "111111" : "000000";
            for(int i=0;i<5;i++) {
                var verifier=i%2==0 ? first : second;
                assertThat(status(()->verifier.login(attemptsPhone,wrong))).isEqualTo(401);
            }
            assertThat(status(()->second.login(attemptsPhone,issued))).isEqualTo(401);
            first.register("Restart login",other);
            restartCode=a.getBean(Capture.class).codes.get(other);
            assertThat(status(()->second.requestOtp(other))).isEqualTo(429);
            report=a.getBean(ChallengeService.class).submit(citizen.getId(),
                    new ChallengeInput("Water issue","Inspection",23.,84.,"Gumla",null,1),
                    new MockMultipartFile("photo","../../photo.png","image/png",photo),
                    new MockMultipartFile("audio","../../note.wav","audio/wav",audio)).id();
            stored=Path.of(b.getBean(ChallengeRepository.class).findById(report).orElseThrow().getAudioPath());
            storedPhoto=Path.of(b.getBean(ChallengeRepository.class).findById(report).orElseThrow().getPhotoPath());
            assertThat(stored.getParent()).isEqualTo(volume);
            assertThat(Files.getPosixFilePermissions(stored)).isEqualTo(PosixFilePermissions.fromString("rw-------"));
            assertThat(storedPhoto.getParent()).isEqualTo(volume);
            assertThat(Files.getPosixFilePermissions(storedPhoto)).isEqualTo(PosixFilePermissions.fromString("rw-------"));
        }
        try(var restarted=instance(false)) {
            var auth=restarted.getBean(AuthService.class);
            assertThat(auth.login(other,restartCode).accessToken()).isNotBlank();
            assertThat(status(()->auth.login(other,restartCode))).isEqualTo(401);
            assertThat(Path.of(restarted.getBean(ChallengeRepository.class).findById(report).orElseThrow().getAudioPath())).isEqualTo(stored);
            assertThat(Files.readAllBytes(stored)).isEqualTo(audio);
            assertThat(restarted.getBean(ChallengeService.class).photo(report,citizenId).bytes()).isEqualTo(photo);
            assertThat(restarted.getBean(ChallengeService.class).photo(report,citizenId).contentType()).isEqualTo("image/png");
            // No provider bean or paid credentials in the production profile.
            assertThat(status(()->auth.register("No delivery","9876500025"))).isEqualTo(503);
            var failures = restarted.getBean(io.micrometer.core.instrument.MeterRegistry.class)
                    .get("platform.otp.delivery.failures").tag("operation", "send").timer();
            assertThat(failures.count()).isEqualTo(1);
            assertThat(failures.totalTime(TimeUnit.NANOSECONDS)).isPositive();
        }
        assertThat(output.getAll()).doesNotContain("Development OTP for",phone,other);
        for(String code:List.of(restartCode,raceCode))
            assertThat(output.getAll()).doesNotMatch("(?s).*(?<![0-9])"+code+"(?![0-9]).*");
    }

    private static int status(Callable<?> action) throws Exception {
        try {action.call();return 200;}
        catch(ResponseStatusException e) {return e.getStatusCode().value();}
    }
    private static List<Integer> race(Callable<?> a,Callable<?> b) throws Exception {
        var start=new CyclicBarrier(2);
        var pool=Executors.newFixedThreadPool(2);
        try {
            var results=new ArrayList<Future<Integer>>();
            for(var task:List.of(a,b))
                results.add(pool.submit(()->{start.await(10,TimeUnit.SECONDS);return status(task);}));
            return List.of(results.getFirst().get(20,TimeUnit.SECONDS),results.getLast().get(20,TimeUnit.SECONDS));
        } finally {pool.shutdownNow();}
    }
}
