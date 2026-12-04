package com.inclineyou.inclineyou_backend.core.payment.dto;

import java.util.List;

/**
 * Sessions that have happened over the last {@code days} days: kept (done), no-shows, and cancelled by the client
 * ({@code cancel_reason = 'client'}). A cancel by the trainer, or by a pause or archive, is not a missed session.
 * The session table records no time of cancelling, so a late cancel cannot be told from an early one.
 */
public record PracticeAttendance(int days, int kept, int noShows, int clientCancelled, List<Day> byWeekday) {
    public record Day(int weekday, int kept, int noShows, int clientCancelled) {}
}
