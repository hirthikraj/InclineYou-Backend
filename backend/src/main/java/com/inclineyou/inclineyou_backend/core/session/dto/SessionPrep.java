package com.inclineyou.inclineyou_backend.core.session.dto;

import java.util.List;

/**
 * What a trainer set up for a session before it happens (V64): when it was booked, whether the client confirmed, the
 * loads changed for this session only, and their own checklist. On the log read ({@code GET /v1/sessions/{id}/log}),
 * absent for a client's own workout.
 */
public record SessionPrep(long bookedAt, Long confirmedAt, List<Target> targets, List<Item> checklist) {

    /** A planned movement's load for this session only; {@code plannedFrom} is the plan row's id, as on the log's exercises. */
    public record Target(String plannedFrom, String load) {}

    public record Item(String id, String body, Long doneAt, long createdAt) {}
}
