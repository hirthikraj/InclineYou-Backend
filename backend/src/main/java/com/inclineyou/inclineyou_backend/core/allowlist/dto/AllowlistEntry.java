package com.inclineyou.inclineyou_backend.core.allowlist.dto;

/**
 * One number on the sign-up allowlist, as the admin page reads it.
 *
 * @param status      {@code active} (may sign up and sign in) or {@code paused} (refused with {@code ACCESS_PAUSED})
 * @param account     what the number has become: {@code trainer}, {@code client}, or null while it has not signed up
 * @param accountName the trainer's name once setup has given one; null otherwise
 */
public record AllowlistEntry(
        String id,
        String phone,
        String note,
        String status,
        String addedBy,
        long createdAt,
        Long pausedAt,
        String account,
        String accountName
) {}
