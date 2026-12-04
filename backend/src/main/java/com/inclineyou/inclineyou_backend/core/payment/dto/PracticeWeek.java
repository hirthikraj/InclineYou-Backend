package com.inclineyou.inclineyou_backend.core.payment.dto;

import java.util.List;

/**
 * The trainer's week as it was booked over the last {@code weeks} whole weeks before today: one cell per weekday
 * (ISO, 1 = Monday) and starting hour with anything booked in it. {@code weeksBooked} is in how many of those weeks
 * that hour held a session (0..weeks), {@code sessions} how many sessions it held in all. Cancelled sessions are out.
 */
public record PracticeWeek(int weeks, String from, String to, List<Cell> cells) {
    public record Cell(int weekday, int hour, int weeksBooked, int sessions) {}
}
