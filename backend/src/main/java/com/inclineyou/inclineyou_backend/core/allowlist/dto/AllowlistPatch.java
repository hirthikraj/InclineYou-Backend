package com.inclineyou.inclineyou_backend.core.allowlist.dto;

import com.inclineyou.inclineyou_backend.shared.wire.Patch;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * {@code PATCH /v1/admin/allowlist/{id}}: pause, resume, or change the note. An absent key leaves it; {@code note: null}
 * clears the note. {@code status} cannot be cleared, so it is a plain field.
 */
public record AllowlistPatch(
        @Pattern(regexp = "active|paused", message = "must be active or paused") String status,
        Patch<@Size(max = 120, message = "at most 120 characters") String> note
) {}
