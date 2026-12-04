package com.inclineyou.inclineyou_backend.core.payment.dto;

import java.util.List;

/**
 * The practice report. {@code week}, {@code attendance}, {@code packEndings}, {@code sources} and {@code clients} were
 * added on 4 Dec 2026 for the Reports page from the reference — additive, every earlier field is unchanged.
 */
public record PracticeReport(String currency, List<PracticeMonth> months, PracticeHeadline headline,
                             List<TopClient> topClients, PracticeWeek week, PracticeAttendance attendance,
                             PackEndings packEndings, List<LeadSourceRow> sources, List<ClientEarning> clients) {}
