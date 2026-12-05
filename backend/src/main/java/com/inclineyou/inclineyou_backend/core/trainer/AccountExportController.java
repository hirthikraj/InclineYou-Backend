package com.inclineyou.inclineyou_backend.core.trainer;

import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.util.UUID;

/**
 * {@code GET /v1/trainers/me/export} — "Download everything": the trainer's whole book as a ZIP of CSVs, streamed
 * (see {@link AccountExportService}). Trainer-only by {@code SecurityConfig}'s default rule; STANDARD tier.
 */
@RestController
@RequiredArgsConstructor
public class AccountExportController {

    private final AccountExportService exports;

    @GetMapping("/v1/trainers/me/export")
    public void export(HttpServletResponse response) throws IOException {
        UUID tid = UUID.fromString(SecurityContextHolder.getContext().getAuthentication().getName());
        exports.export(tid, filename -> {
            response.setStatus(200);
            response.setContentType("application/zip");
            response.setHeader("Content-Disposition", "attachment; filename=\"" + filename + "\"");
            response.setHeader("Cache-Control", "no-store");
            return response.getOutputStream();
        });
    }
}
