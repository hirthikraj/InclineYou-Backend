package com.inclineyou.inclineyou_backend.core.payment.dto;

/** {@code takeHomeGym} (4 Dec 2026, additive): the part of {@code takeHome} that came from gym clients. */
public record PracticeMonth(String month, int delivered, int noShows, int cancelled, int activeClients,
                            int newClients, int archived, String billed, String collected, String takeHome,
                            String takeHomeGym) {}
