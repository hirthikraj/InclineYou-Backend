package com.inclineyou.inclineyou_backend.core.client.dto;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

import java.math.BigDecimal;
import java.util.List;

/** {@code GET /v1/clients/{id}}: the L3 summary row, flattened, plus the client's own fields and the pinned notes the header draws. */
public record ClientDetail(
        @JsonUnwrapped ClientSummary summary,
        String dateOfBirth,
        BigDecimal heightCm,
        String activityLevel,
        String goal,
        List<PinnedNote> pinnedNotes,
        /* V43: female · male · other · prefer_not_to_say, or null when not given. Appended, never reordered. */
        String gender,
        /* V54: the goal's why, date and measures — null when there is no goal. Appended, never reordered. */
        Goal goalDetail
) {
    public record PinnedNote(String id, String body, long updatedAt) {}

    /** {@code setOn} / {@code targetOn} are {@code yyyy-MM-dd}; {@code setBy} is trainer or client. */
    public record Goal(String why, String targetOn, String setOn, String setBy, List<GoalMeasure> measures) {}

    /** {@code start} and {@code now} are assessment readings, null until one exists; one reading is both. */
    public record GoalMeasure(String key, String label, String unit, BigDecimal target, Reading start, Reading now) {}

    /** {@code at}: epoch ms, when the assessment was completed. */
    public record Reading(BigDecimal value, long at, String assessmentId) {}

    /**
     * The ETag, and deliberately NOT {@code version}: {@code version} is
     * {@code client.updated_at}, the If-Match for a PATCH, and a pinned note or
     * a session marked done changes this response without touching that
     * column. A hash of the whole answer is the only tag a 304 can trust.
     */
    public String etag() {
        return com.inclineyou.inclineyou_backend.shared.util.ContentTag.of(this);
    }
}
