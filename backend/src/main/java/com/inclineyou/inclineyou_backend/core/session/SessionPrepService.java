package com.inclineyou.inclineyou_backend.core.session;

import com.inclineyou.inclineyou_backend.core.session.dto.PrepRequests;
import com.inclineyou.inclineyou_backend.core.session.dto.SessionPrep;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.RoundingMode;
import java.util.UUID;

/**
 * Getting ready for a session that has not happened (V64, the upcoming session page): the client's yes, a load
 * changed for this session only, and the trainer's own checklist. Every write answers the whole {@link SessionPrep}.
 *
 * <p>A client's own workout (R107) is not the trainer's to prepare: 404, as every trainer verb answers it. A cancelled
 * or no-show session has nothing ahead of it to prepare for: the same 409s the log's start gives. A session-only
 * target is refused once the log is open — the sets carry their own targets then, and the log is where they change;
 * the checklist and the confirmation stay writable, because ticking "film the goblet squat" happens mid-session.
 */
@Service
@RequiredArgsConstructor
public class SessionPrepService {

    /** A checklist is a few lines to remember, not a plan. */
    static final int MAX_ITEMS = 20;

    private final SessionPrepJdbcRepository repo;

    public SessionPrep read(UUID sessionId) {
        return repo.read(sessionId);
    }

    @Transactional
    public SessionPrep confirm(UUID trainerId, UUID sessionId, PrepRequests.Confirm req) {
        var s = live(trainerId, sessionId);
        if (!"scheduled".equals(s.status())) {
            throw ApiException.conflict("SESSION_NOT_UPCOMING", "This session is already marked, so there is nothing to confirm.");
        }
        repo.confirm(s.id(), req.confirmed());
        return repo.read(s.id());
    }

    @Transactional
    public SessionPrep setTarget(UUID trainerId, UUID sessionId, UUID plannedFrom, PrepRequests.Target req) {
        var s = beforeLog(trainerId, sessionId);
        var load = req.load().setScale(2, RoundingMode.HALF_UP);
        if (repo.setTarget(s, plannedFrom, load) == 0) throw notInPlan();
        return repo.read(s.id());
    }

    @Transactional
    public SessionPrep clearTarget(UUID trainerId, UUID sessionId, UUID plannedFrom) {
        var s = beforeLog(trainerId, sessionId);
        repo.clearTarget(s.id(), plannedFrom);
        return repo.read(s.id());
    }

    @Transactional
    public SessionPrep addItem(UUID trainerId, UUID sessionId, PrepRequests.NewItem req) {
        var s = live(trainerId, sessionId);
        var owner = repo.itemSession(req.id());
        if (owner.isPresent()) {
            if (!owner.get().equals(s.id())) throw ApiException.idConflict();
            return repo.read(s.id());   // a replay
        }
        if (repo.itemCount(s.id()) >= MAX_ITEMS) {
            throw ApiException.conflict("CHECKLIST_FULL", "A session's checklist holds " + MAX_ITEMS + " lines. Tick or remove one first.");
        }
        repo.addItem(s, req.id(), req.body().strip());
        return repo.read(s.id());
    }

    @Transactional
    public SessionPrep editItem(UUID trainerId, UUID sessionId, UUID itemId, PrepRequests.EditItem req) {
        var s = live(trainerId, sessionId);
        String body = req.body() == null ? null : req.body().strip();
        if (body != null && body.isEmpty()) throw ApiException.validation("body: must not be blank");
        if (repo.editItem(s.id(), itemId, body, req.done()) == 0) throw ApiException.notFound("That line is not on this session's checklist.");
        return repo.read(s.id());
    }

    @Transactional
    public SessionPrep deleteItem(UUID trainerId, UUID sessionId, UUID itemId) {
        var s = live(trainerId, sessionId);
        repo.deleteItem(s.id(), itemId);   // idempotent: a line already gone is gone
        return repo.read(s.id());
    }

    private SessionPrepJdbcRepository.Head live(UUID trainerId, UUID sessionId) {
        var s = repo.lock(trainerId, sessionId).orElseThrow(SessionPrepService::notYours);
        if (!"trainer".equals(s.loggedBy())) throw notYours();
        if ("cancelled".equals(s.status())) {
            throw ApiException.conflict("SESSION_CANCELLED", "This session was cancelled, so there is nothing to get ready for.");
        }
        if ("no_show".equals(s.status())) {
            throw ApiException.conflict("SESSION_NO_SHOW", "This session was marked a no-show, so there is nothing to get ready for.");
        }
        return s;
    }

    private SessionPrepJdbcRepository.Head beforeLog(UUID trainerId, UUID sessionId) {
        var s = live(trainerId, sessionId);
        if (s.startedAt() != null || !"scheduled".equals(s.status())) {
            throw ApiException.conflict("SESSION_STARTED", "This session's log is open, so change the weight on the log instead.");
        }
        if (s.workoutId() == null) throw notInPlan();
        return s;
    }

    private static ApiException notYours() {
        return ApiException.notFound("That session is not on your diary.");
    }

    private static ApiException notInPlan() {
        return ApiException.notFound("That movement is not in this session's plan.");
    }
}
