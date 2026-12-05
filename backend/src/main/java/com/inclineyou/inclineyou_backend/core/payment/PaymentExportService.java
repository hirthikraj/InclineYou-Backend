package com.inclineyou.inclineyou_backend.core.payment;

import com.inclineyou.inclineyou_backend.core.payment.dto.LedgerQuery;
import com.inclineyou.inclineyou_backend.core.tenant.WorkspaceClock;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.Writer;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.UUID;

/**
 * The ledger as CSV — api-contract Business L7.
 *
 * <p>Streamed, in the REQUEST thread. RLS labels the connection per request, so a
 * {@code StreamingResponseBody} on another thread would read with no workspace and
 * correctly see nothing. Instead this walks the ledger's own keyset — 200 rows a
 * page through {@link PackageReadService#payments} — and flushes each page as it
 * arrives, so memory stays flat however long the span and the export can never
 * disagree with the screen's filters and order. Every refusal is decided before
 * the first byte (the caller opens its response only once the first page has been
 * read), so a bad range is a clean 400 and not a file cut short.
 *
 * <p>Every page is read in ONE read-only REPEATABLE READ transaction (20 Nov 2026). The pages walk
 * {@code book_at}, and {@code book_at} moves when a pending payment is marked paid (it becomes
 * {@code paid_at}): with each page its own snapshot, a payment marked paid while the file streamed
 * jumped past the part already written and was missing from the file, or, paid with an earlier
 * date, written twice. One snapshot makes the file one moment of the book. The cost is one pooled
 * connection held while the file streams; a solo trainer's three years is a few thousand rows.
 *
 * <p>Cells starting with {@code = + - @}, a tab or a carriage return are prefixed with an apostrophe
 * (OWASP's CSV-injection list): a payment's client name, reference and note are typed by people,
 * and a spreadsheet would run them.
 */
@Service
@RequiredArgsConstructor
public class PaymentExportService {

    private static final int PAGE = 200;
    private static final String HEADER =
            "bookAt,date,client,package,status,collectedBy,method,reference,amount,gym,trainer,currency,note";

    private final PackageReadService reads;
    private final WorkspaceClock clock;

    /** Where the CSV goes: opened once, after the first page is known good, with the file's name. */
    public interface Sink {
        Writer open(String filename) throws IOException;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void export(UUID tid, String from, String to, String status, String method, String clientId,
                       String collectedBy, String clientType, Sink sink) throws IOException {
        LocalDate f = WorkspaceClock.parseDate(from, "from");
        LocalDate t = WorkspaceClock.parseDate(to, "to");
        if (f == null || t == null) throw ApiException.validation("from and to: both are required, as yyyy-MM-dd");
        if (!t.isAfter(f)) throw ApiException.validation("to: must be after from");
        if (t.isAfter(f.plusYears(3))) throw ApiException.rangeTooLarge("at most 3 years in one export");

        // The first page is read BEFORE the response is committed, so a bad filter value is a 400.
        var first = reads.payments(tid, query(f, t, status, method, clientId, collectedBy, clientType, null));

        var zone = clock.zone();
        var day = DateTimeFormatter.ISO_LOCAL_DATE.withZone(zone);
        Writer w = sink.open("payments-" + f + "-to-" + t + ".csv");
        w.write(HEADER);
        w.write("\r\n");
        var page = first;
        while (true) {
            for (var r : page.items()) {
                w.write(String.join(",",
                        String.valueOf(r.bookAt()),
                        day.format(Instant.ofEpochMilli(r.bookAt())),
                        cell(r.clientName() == null ? DELETED_CLIENT : r.clientName()), cell(r.packageName()), cell(r.status()), cell(r.collectedBy()),
                        cell(r.method()), cell(r.reference()), r.amount(),
                        r.split() == null ? "" : r.split().gym(),
                        r.split() == null ? "" : r.split().trainer(),
                        cell(r.currency()), cell(r.note())));
                w.write("\r\n");
            }
            w.flush();
            if (page.nextCursor() == null) break;
            page = reads.payments(tid, query(f, t, status, method, clientId, collectedBy, clientType, page.nextCursor()));
        }
        w.flush();
    }

    private static LedgerQuery query(LocalDate f, LocalDate t, String status, String method, String clientId,
                                     String collectedBy, String clientType, String cursor) {
        return new LedgerQuery(status, f.toString(), t.toString(), method, clientId, null,
                collectedBy, clientType, PAGE, cursor, false);
    }

    /**
     * The name column for a client who was deleted (and so erased) since: the row's amount and date are the
     * trainer's books and stay, the name does not. The web draws the same words.
     */
    static final String DELETED_CLIENT = "Deleted client";

    /** What a spreadsheet may read as the start of a formula: OWASP's list, tab and CR included. */
    private static final String FORMULA_START = "=+-@\t\r";

    /** RFC 4180 quoting plus the spreadsheet-formula guard. */
    public static String cell(String v) {
        if (v == null || v.isEmpty()) return "";
        if (FORMULA_START.indexOf(v.charAt(0)) >= 0) v = "'" + v;
        if (v.indexOf(',') >= 0 || v.indexOf('"') >= 0 || v.indexOf('\n') >= 0 || v.indexOf('\r') >= 0) {
            return "\"" + v.replace("\"", "\"\"") + "\"";
        }
        return v;
    }
}
