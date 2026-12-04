package com.inclineyou.inclineyou_backend.core.payment.dto;

/**
 * Packs (not single-session sales) that ended — completed or expired — over the last {@code days} days.
 * {@code renewed}: the client has bought a pack since (sold after the one that ended, cancelled and refunded ones
 * aside). {@code left}: not renewed, and the client has been archived. The rest are still deciding.
 */
public record PackEndings(int days, int ended, int renewed, int left) {}
