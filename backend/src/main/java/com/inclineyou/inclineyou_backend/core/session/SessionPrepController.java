package com.inclineyou.inclineyou_backend.core.session;

import com.inclineyou.inclineyou_backend.core.session.dto.PrepRequests;
import com.inclineyou.inclineyou_backend.core.session.dto.SessionPrep;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/** api-contract Log session P1–P6 (V64): getting an upcoming session ready. Read on the log ({@code prep}). */
@RestController
@RequestMapping("/v1/sessions/{id}")
@RequiredArgsConstructor
public class SessionPrepController {

    private final SessionPrepService prep;

    private static UUID trainerId() {
        return UUID.fromString(SecurityContextHolder.getContext().getAuthentication().getName());
    }

    @PostMapping("/confirm")
    public SessionPrep confirm(@PathVariable UUID id, @Valid @RequestBody PrepRequests.Confirm req) {
        return prep.confirm(trainerId(), id, req);
    }

    @PutMapping("/targets/{plannedFrom}")
    public SessionPrep setTarget(@PathVariable UUID id, @PathVariable UUID plannedFrom,
                                 @Valid @RequestBody PrepRequests.Target req) {
        return prep.setTarget(trainerId(), id, plannedFrom, req);
    }

    @DeleteMapping("/targets/{plannedFrom}")
    public SessionPrep clearTarget(@PathVariable UUID id, @PathVariable UUID plannedFrom) {
        return prep.clearTarget(trainerId(), id, plannedFrom);
    }

    @PostMapping("/checklist")
    public SessionPrep addItem(@PathVariable UUID id, @Valid @RequestBody PrepRequests.NewItem req) {
        return prep.addItem(trainerId(), id, req);
    }

    @PatchMapping("/checklist/{itemId}")
    public SessionPrep editItem(@PathVariable UUID id, @PathVariable UUID itemId,
                                @Valid @RequestBody PrepRequests.EditItem req) {
        return prep.editItem(trainerId(), id, itemId, req);
    }

    @DeleteMapping("/checklist/{itemId}")
    public SessionPrep deleteItem(@PathVariable UUID id, @PathVariable UUID itemId) {
        return prep.deleteItem(trainerId(), id, itemId);
    }
}
