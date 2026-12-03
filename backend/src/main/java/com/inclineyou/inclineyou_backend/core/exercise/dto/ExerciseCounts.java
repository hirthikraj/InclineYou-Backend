package com.inclineyou.inclineyou_backend.core.exercise.dto;

import java.util.List;

/**
 * {@code GET /v1/exercises/counts} — how many exercises each muscle has under every filter BUT the muscle ones
 * (3 Dec 2026). The library's body map draws a count on each muscle; with kit, level or a search in force, the
 * whole-library counts {@code /meta} gives said *Quads 78* over a list of fifteen. These are the counts of the list
 * the trainer would get by picking that muscle next.
 *
 * <p>{@code total} is every exercise the other filters let through; {@code muscles} counts by main muscle
 * ({@code target}), {@code secondary} by each muscle an exercise also works. A muscle with nothing left is absent,
 * never zero, so the answer stays the size of what is there.
 */
public record ExerciseCounts(int total, List<ExerciseMeta.Facet> muscles, List<ExerciseMeta.Facet> secondary) {}
