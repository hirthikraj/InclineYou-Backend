package com.inclineyou.inclineyou_backend.core.trainer.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * V57: what InclineYou has seen the trainer coach: distinct clients with a session they delivered, those sessions, and
 * the day of the first ({@code YYYY-MM-DD}, absent before any). {@code trainer_coached_counts()}.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record CoachedCounts(int clients, int sessions, String firstSessionOn) {}
