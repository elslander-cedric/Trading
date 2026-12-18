package trading.backend.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class OrderSettingsTest {

    @TempDir
    Path dir;

    @Test
    void withoutAFileThereIsNoLimitAndTheLiveAccountIsLocked() {
        var s = OrderSettings.load(dir);
        assertNull(s.orderValueLimit());
        assertFalse(s.allowLiveAccount());
        assertTrue(s.problem().contains("does not exist"), s.problem());
    }

    @Test
    void readsTheLimitAndTheLiveAccountSwitch() throws Exception {
        Files.writeString(dir.resolve("orders.properties"), "orderValueLimit=5000\norderValueLimitCurrency=eur\nallowLiveAccount=true\n");
        assertEquals(new OrderSettings(5000.0, "EUR", true, null), OrderSettings.load(dir));
    }

    @Test
    void aLimitWithoutCurrencyOrBelowZeroIsNoLimit() throws Exception {
        Files.writeString(dir.resolve("orders.properties"), "orderValueLimit=5000\n");
        assertNull(OrderSettings.load(dir).orderValueLimit());
        Files.writeString(dir.resolve("orders.properties"), "orderValueLimit=-1\norderValueLimitCurrency=EUR\n");
        assertNull(OrderSettings.load(dir).orderValueLimit());
        Files.writeString(dir.resolve("orders.properties"), "orderValueLimit=lots\norderValueLimitCurrency=EUR\n");
        assertTrue(OrderSettings.load(dir).problem().contains("not a number"));
    }

    @Test
    void theLiveAccountStaysLockedUnlessTheFileSaysTrue() throws Exception {
        Files.writeString(dir.resolve("orders.properties"), "orderValueLimit=5000\norderValueLimitCurrency=EUR\nallowLiveAccount=yes\n");
        assertFalse(OrderSettings.load(dir).allowLiveAccount());
    }
}
