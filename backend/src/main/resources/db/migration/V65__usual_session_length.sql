-- V65 (5 Dec 2026, branch UI-revamp) — the trainer's usual session length, asked on setup's When you work step.
--
-- trainer_business.session_minutes: how long a session runs when nothing more particular says so. Until now that was
-- a literal 60 in three places — a booking with no length and no client length (SessionBookingService), a standing
-- slot booked ahead (ClientScheduleJdbcRepository.book) and the overlap check on a client's week
-- (ClientScheduleService). They read this column now, in that same last place: a booking's own length, then the
-- slot's, then the client's week, then this. Default 60, so every trainer's sessions stay exactly as they were.
--
-- 15 to 240 in steps of 5: the step offers 30 · 45 · 60 · 90, and Settings may offer others later. On
-- trainer_business, so erase_account()'s delete of that row takes it.

ALTER TABLE trainer_business
    ADD COLUMN session_minutes smallint NOT NULL DEFAULT 60,
    ADD CONSTRAINT trainer_business_session_minutes CHECK (session_minutes BETWEEN 15 AND 240 AND session_minutes % 5 = 0);
