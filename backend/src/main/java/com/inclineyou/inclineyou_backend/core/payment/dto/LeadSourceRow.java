package com.inclineyou.inclineyou_backend.core.payment.dto;

/**
 * Clients added in the span, prospects included, by where they came from (V48 {@code lead_source}; null = not
 * recorded): how many trained at least once, how many paid anything, and the trainer's part of what they paid.
 */
public record LeadSourceRow(String source, int clients, int trained, int paying, String earned) {}
