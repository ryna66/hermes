package in.sih.platform.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@ExtendWith(OutputCaptureExtension.class)
class ApiExceptionHandlerTest {
    private final MockMvc http=MockMvcBuilders.standaloneSetup(new FailureController())
            .setControllerAdvice(new ApiExceptionHandler()).build();

    @Test void unexpectedFailureCanBeCorrelatedWithoutLoggingPrivateValues(CapturedOutput output) throws Exception {
        String privateText="private-report-947", phone="9876500042", otp="654321", token="secret-bearer-token";
        var response=http.perform(get("/api/diagnostics/fail/{secret}",privateText)
                        .param("phone",phone).header("Authorization","Bearer "+token))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.message").value("Internal server error"))
                .andReturn().getResponse();
        String requestId=response.getHeader("X-Request-Id");
        assertThat(requestId).matches("[0-9a-f-]{36}");
        assertThat(new ObjectMapper().readTree(response.getContentAsString()).path("requestId").asText()).isEqualTo(requestId);
        assertThat(output.toString()).contains("requestId="+requestId,"method=GET",
                "route=/api/diagnostics/fail/{secret}","exception=java.lang.IllegalStateException","origin=")
                .doesNotContain(privateText,phone,otp,token,"Failure details:");

        http.perform(get("/api/diagnostics/explicit-fail"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.message").value("Internal server error"))
                .andExpect(jsonPath("$.requestId").exists())
                .andExpect(header().exists("X-Request-Id"));
        assertThat(output.toString()).doesNotContain("private failure reason");
    }

    @Test void expectedValidationAuthorizationAndConflictKeepTheirResponsesQuiet(CapturedOutput output) throws Exception {
        http.perform(post("/api/diagnostics/validate").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors[0].field").value("text"))
                .andExpect(jsonPath("$.requestId").doesNotExist()).andExpect(header().doesNotExist("X-Request-Id"));
        http.perform(get("/api/diagnostics/denied"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.message").value("Forbidden"))
                .andExpect(jsonPath("$.requestId").doesNotExist()).andExpect(header().doesNotExist("X-Request-Id"));
        http.perform(get("/api/diagnostics/conflict"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.message").value("Already submitted"))
                .andExpect(jsonPath("$.requestId").doesNotExist()).andExpect(header().doesNotExist("X-Request-Id"));
        assertThat(output.toString()).doesNotContain("Unexpected server failure");
    }

    @Test void disconnectedResponseDoesNotTriggerAnotherWrite(CapturedOutput output) throws Exception {
        http.perform(get("/api/diagnostics/disconnected"))
                .andExpect(content().string("")).andExpect(header().doesNotExist("X-Request-Id"));
        assertThat(output.toString()).doesNotContain("Unexpected server failure");
    }

    @RestController
    static class FailureController {
        @GetMapping("/api/diagnostics/disconnected") void disconnected() throws AsyncRequestNotUsableException {
            throw new AsyncRequestNotUsableException("Response is closed");
        }
        @GetMapping("/api/diagnostics/fail/{secret}") void fail(@PathVariable String secret) {
            throw new IllegalStateException("Failure details: "+secret+" 9876500042 654321 secret-bearer-token");
        }
        @GetMapping("/api/diagnostics/explicit-fail") void explicitFail() {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,"private failure reason");
        }
        @PostMapping("/api/diagnostics/validate") void validate(@Valid @RequestBody Payload payload) {}
        @GetMapping("/api/diagnostics/denied") void denied() {throw new AccessDeniedException("private permission detail");}
        @GetMapping("/api/diagnostics/conflict") void conflict() {throw new ResponseStatusException(HttpStatus.CONFLICT,"Already submitted");}
    }

    record Payload(@NotBlank String text) {}
}
