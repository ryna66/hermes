package in.sih.platform.challenge;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.*;

public record ChallengeInput(
        @NotBlank @Size(max = 255) String title,
        @NotBlank @Size(max = 10000) String description,
        @NotNull @DecimalMin("-90") @DecimalMax("90") Double latitude,
        @NotNull @DecimalMin("-180") @DecimalMax("180") Double longitude,
        @NotBlank @Size(max = 255) String district,
        Category category,
        @JsonAlias("affected_people") @Min(1) Integer affectedPeople,
        boolean publishAudio) {
    public ChallengeInput(String title, String description, Double latitude, Double longitude, String district,
                          Category category, Integer affectedPeople) {
        this(title, description, latitude, longitude, district, category, affectedPeople, false);
    }
}
