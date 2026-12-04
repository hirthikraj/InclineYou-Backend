package com.inclineyou.inclineyou_backend.core.trainer.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * V56 — what the trainer says about ONE of their certificates, keyed by its id in {@code certifications}. Every field is
 * optional: {@code year} earned, {@code validUntil} as {@code YYYY-MM} when it expires, {@code number} as printed, and
 * {@code hidden} true to keep it off everything a client reads ({@code shown_certifications()}). Nobody checks any of it.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record CertificationDetail(Integer year, String validUntil, String number, Boolean hidden) {}
