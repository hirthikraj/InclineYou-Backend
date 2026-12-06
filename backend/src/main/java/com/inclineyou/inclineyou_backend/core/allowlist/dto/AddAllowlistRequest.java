package com.inclineyou.inclineyou_backend.core.allowlist.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** {@code POST /v1/admin/allowlist}. The phone may be typed as ten digits or with +91; the service normalises it. */
public record AddAllowlistRequest(
        @NotBlank(message = "required") @Size(max = 20, message = "at most 20 characters") String phone,
        @Size(max = 120, message = "at most 120 characters") String note
) {}
