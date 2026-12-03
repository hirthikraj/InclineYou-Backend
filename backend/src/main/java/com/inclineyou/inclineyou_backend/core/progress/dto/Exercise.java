package com.inclineyou.inclineyou_backend.core.progress.dto;

/**
 * One exercise's name, given once per page of set-history rather than once per set. {@code bodyPart} (appended 3 Dec
 * 2026) is the library's ten-value {@code exercise.body_part}, or null for a custom movement that has none: the client
 * file's Progress tab says which part of the body moved, and could not without it.
 */
public record Exercise(String name, String equipment, boolean custom, String bodyPart) {}
