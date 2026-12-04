package com.inclineyou.inclineyou_backend.core.trainer.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * V57: one place the trainer has coached, on the profile's Experience tab. {@code place} is free text ("Iron Temple
 * Fitness", "Independent"); {@code role} what they did there. Years, not dates: nobody remembers the month they started
 * at a gym in 2016. {@code current} means they still work there, and then {@code to} is absent.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record CoachedPlace(String place, String role, Integer from, Integer to, Boolean current) {}
