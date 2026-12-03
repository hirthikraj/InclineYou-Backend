package com.inclineyou.inclineyou_backend.core.client;

import com.inclineyou.inclineyou_backend.core.assessment.AssessmentCatalogue;
import com.inclineyou.inclineyou_backend.core.assessment.AssessmentJdbcRepository;
import com.inclineyou.inclineyou_backend.core.client.dto.ClientDetail;
import com.inclineyou.inclineyou_backend.core.tenant.WorkspaceClock;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * api-contract 1.1 Client file — the header every tab draws ({@code GET /v1/clients/{id}}). There is no measurement
 * history here: a body is measured in an assessment and nowhere else, so the client file's measurements are the
 * assessments' own (the {@code GET /v1/assessments} reads), and {@code GET /v1/clients/{id}/readings} was removed.
 */
@Service
@RequiredArgsConstructor
public class ClientFileService {

    private final ClientJdbcRepository clients;
    private final ClientNoteJdbcRepository notes;
    private final ClientSummaryService summaries;
    private final AssessmentJdbcRepository assessments;
    private final WorkspaceClock clock;

    /** An archived client still opens; 404 only when not yours. */
    public ClientDetail get(UUID trainerId, UUID clientId) {
        var summary = summaries.one(trainerId, clientId)
                .orElseThrow(() -> ApiException.notFound("That client is not on your roster."));
        var own = clients.ownFields(clientId);
        summary = summary.withPortal(summary.portal().withExtras(clients.portalExtras(clientId)));
        return new ClientDetail(summary, own.dateOfBirth(), own.heightCm(), own.activityLevel(), own.goal(),
                notes.pinned(clientId), own.gender(), own.goal() == null ? null : goal(clientId));
    }

    /**
     * V54: the goal's line, and each measure's START and NOW read from the assessments — never stored, because a body
     * is measured in an assessment and nowhere else. START is the last reading on or before the day the goal was set
     * (what it was set against), or the first after it when nothing came before; NOW is the newest. One reading is
     * both, and the file says so rather than drawing a change that never happened.
     */
    private ClientDetail.Goal goal(UUID clientId) {
        var line = clients.goalLine(clientId);
        var keys = line.targets().stream().map(t -> t.key()).toList();
        var points = assessments.history(clientId, keys);
        var cutoff = line.setOn() == null ? null
                : LocalDate.parse(line.setOn()).plusDays(1).atStartOfDay(clock.zone()).toInstant();
        var measures = new ArrayList<ClientDetail.GoalMeasure>();
        for (var t : line.targets()) {
            var m = AssessmentCatalogue.BY_KEY.get(t.key());
            List<AssessmentJdbcRepository.HistoryPoint> mine = points.stream().filter(p -> p.key().equals(t.key())).toList();
            AssessmentJdbcRepository.HistoryPoint start = null;
            for (var p : mine) if (cutoff != null && p.at().isBefore(cutoff)) start = p;
            if (start == null && !mine.isEmpty()) start = mine.get(0);
            var now = mine.isEmpty() ? null : mine.get(mine.size() - 1);
            measures.add(new ClientDetail.GoalMeasure(t.key(), m == null ? t.key() : m.label(), m == null ? "" : m.unit(),
                    t.target(), reading(start), reading(now)));
        }
        return new ClientDetail.Goal(line.why(), line.targetOn(), line.setOn(), line.setBy(), measures);
    }

    private static ClientDetail.Reading reading(AssessmentJdbcRepository.HistoryPoint p) {
        return p == null ? null : new ClientDetail.Reading(p.value(), p.at().toEpochMilli(), p.assessmentId());
    }

    void requireOwned(UUID trainerId, UUID clientId) {
        if (!clients.isOwned(trainerId, clientId)) throw ApiException.notFound("That client is not on your roster.");
    }
}
