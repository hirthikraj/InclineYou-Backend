package com.inclineyou.inclineyou_backend.core.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

class AssessmentBoundTest {

    @Test
    void aPercentageIsAtMost100() {
        var b = AssessmentCatalogue.boundOf("body_fat");
        assertTrue(b.allows(new BigDecimal("18")));
        assertTrue(b.allows(new BigDecimal("100")));
        assertFalse(b.allows(new BigDecimal("100.5")), "body fat took 18,000 and called it fine");
        assertFalse(b.allows(BigDecimal.ZERO));
        assertEquals("must be above 0 and at most 100", b.rule());
    }

    @Test
    void aMassKeepsTheOldCeiling() {
        var b = AssessmentCatalogue.boundOf("weight");
        assertNull(b.max());
        assertTrue(b.allows(new BigDecimal("250")));
        assertEquals("must be above 0 and below 100,000", b.rule());
    }
}
