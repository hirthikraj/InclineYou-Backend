package com.inclineyou.inclineyou_backend.core.trainer;

import com.inclineyou.inclineyou_backend.core.payment.PaymentExportService;
import com.inclineyou.inclineyou_backend.core.tenant.WorkspaceClock;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * "Download everything" (5 Dec 2026): the trainer's whole book as a ZIP of spreadsheets, one CSV per kind of record
 * ({@link AccountExportJdbcRepository#SHEETS}) and a README that says what each file holds.
 *
 * <p>Streamed in the request thread, for the reason {@link PaymentExportService} gives: RLS labels the connection per
 * request, so another thread would read nothing. Every sheet is read in ONE read-only REPEATABLE READ transaction, so
 * the files agree with each other — a payment in {@code payments.csv} has its pack in {@code packages.csv} even if
 * somebody recorded one while the file streamed.
 *
 * <p>Cells use the payments export's {@link PaymentExportService#cell} — RFC 4180 quoting and the spreadsheet-formula
 * guard, since names, notes and answers are typed by people. Times are written in the workspace's zone with their
 * offset ({@code 2026-12-05T09:30+05:30}); lists and JSON as their text. Each file starts with a UTF-8 byte-order mark
 * so Excel reads a Tamil or Hindi name as itself rather than as mojibake.
 */
@Service
@RequiredArgsConstructor
public class AccountExportService {

    private final AccountExportJdbcRepository repo;
    private final WorkspaceClock clock;

    /** Where the ZIP goes: opened once, with the file's name, before the first sheet is read. */
    public interface Sink {
        OutputStream open(String filename) throws IOException;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void export(UUID trainerId, Sink sink) throws IOException {
        ZoneId zone = clock.zone();
        String today = LocalDate.now(zone).toString();
        var zip = new ZipOutputStream(sink.open("inclineyou-export-" + today + ".zip"), StandardCharsets.UTF_8);
        Writer w = new OutputStreamWriter(zip, StandardCharsets.UTF_8);

        zip.putNextEntry(new ZipEntry("README.txt"));
        w.write(readme(today, zone));
        w.flush();
        zip.closeEntry();

        for (var sheet : AccountExportJdbcRepository.SHEETS) {
            zip.putNextEntry(new ZipEntry(sheet.file()));
            w.write('﻿');
            repo.read(sheet, trainerId, new AccountExportJdbcRepository.Rows() {
                @Override
                public void header(List<String> columns) throws IOException {
                    w.write(String.join(",", columns));
                    w.write("\r\n");
                }

                @Override
                public void row(ResultSet rs, int columns) throws SQLException, IOException {
                    for (int i = 1; i <= columns; i++) {
                        if (i > 1) w.write(',');
                        w.write(PaymentExportService.cell(text(rs, i, zone)));
                    }
                    w.write("\r\n");
                }
            });
            w.flush();
            zip.closeEntry();
        }
        zip.finish();
        zip.flush();
    }

    private static final DateTimeFormatter WHEN = DateTimeFormatter.ISO_OFFSET_DATE_TIME;

    /** One value as a spreadsheet reads it: a time in the workspace's zone, true/false, a list as its text. */
    static String text(ResultSet rs, int i, ZoneId zone) throws SQLException {
        int type = rs.getMetaData().getColumnType(i);
        if (type == Types.TIMESTAMP || type == Types.TIMESTAMP_WITH_TIMEZONE) {
            var t = rs.getObject(i, OffsetDateTime.class);
            return t == null ? null : WHEN.format(t.atZoneSameInstant(zone).toOffsetDateTime().withNano(0));
        }
        Object v = rs.getObject(i);
        if (v == null) return null;
        if (v instanceof Array a) {
            Object[] items = (Object[]) a.getArray();
            var parts = new String[items.length];
            for (int k = 0; k < items.length; k++) parts[k] = String.valueOf(items[k]);
            return String.join("; ", parts);
        }
        if (v instanceof java.math.BigDecimal d) return d.toPlainString();
        return v.toString();
    }

    private static String readme(String today, ZoneId zone) {
        var b = new StringBuilder();
        b.append("Your InclineYou data, downloaded ").append(today).append(".\r\n\r\n");
        b.append("Each .csv file opens in Excel, Google Sheets or Numbers. The first row names the columns.\r\n");
        b.append("Times are in ").append(zone.getId()).append(" with their offset. The id columns let you match rows\r\n");
        b.append("across files (a set's session_exercise_id is an id in session_exercises.csv, and so on).\r\n");
        b.append("This covers the workspace you were in when you downloaded it. A deleted client's money is kept as\r\n");
        b.append("amounts and dates and shown as \"Deleted client\"; everything else about them was erased.\r\n\r\n");
        for (var s : AccountExportJdbcRepository.SHEETS) b.append(s.file()).append(" - ").append(s.about()).append("\r\n");
        return b.toString();
    }
}
