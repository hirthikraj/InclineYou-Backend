package com.inclineyou.inclineyou_backend.core.session.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.UUID;

/** The bodies of the upcoming session's writes (V64). */
public final class PrepRequests {
    private PrepRequests() {}

    public record Confirm(@NotNull Boolean confirmed) {}

    /** Kilograms, to two places; the plan's own load is allowed and means "keep it". */
    public record Target(@NotNull @DecimalMin("0") @DecimalMax("1000") BigDecimal load) {}

    /** {@code id} is client-minted, so a replay adds nothing. */
    public record NewItem(@NotNull UUID id, @NotBlank @Size(max = 140) String body) {}

    /** Absent = leave it. A line cannot be emptied, only deleted. */
    public record EditItem(@Size(max = 140) String body, Boolean done) {}
}
