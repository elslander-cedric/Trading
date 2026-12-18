package trading.backend.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.List;
import org.junit.jupiter.api.Test;

class MaxLossTest {

    @Test
    void aLongCallLosesItsPremium() {
        assertEquals(250.0, MaxLoss.of(List.of(new MaxLoss.OptionLeg(true, 100, 1, 100)), 250));
    }

    @Test
    void aShortPutLosesTheStrikeLessTheCredit() {
        assertEquals(9_800.0, MaxLoss.of(List.of(new MaxLoss.OptionLeg(false, 100, -1, 100)), -200));
    }

    @Test
    void aShortCallHasNoBound() {
        assertNull(MaxLoss.of(List.of(new MaxLoss.OptionLeg(true, 100, -1, 100)), -200));
    }

    @Test
    void aProfitableStructureLosesNothing() {
        // Paid a negative amount for a long call: never below 0.
        assertEquals(0.0, MaxLoss.of(List.of(new MaxLoss.OptionLeg(true, 100, 1, 100)), -10));
    }
}
