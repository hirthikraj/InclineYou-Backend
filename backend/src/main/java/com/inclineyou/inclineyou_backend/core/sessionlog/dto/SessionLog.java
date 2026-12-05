package com.inclineyou.inclineyou_backend.core.sessionlog.dto;

import com.inclineyou.inclineyou_backend.core.session.dto.SessionRow;

import java.util.List;

/** Everything the console draws, in one read. {@code session} is the Schedule row (L4 shape). */
public record SessionLog(SessionRow session, LogClient client, LogProgram program,
                         List<ExerciseEntry> exercises, Totals totals,
                         /** V64: what the trainer set up ahead of it; absent on a client's own workout. Additive. */
                         @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                         com.inclineyou.inclineyou_backend.core.session.dto.SessionPrep prep) {}
