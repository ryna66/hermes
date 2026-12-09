package in.sih.platform.config;

import io.micrometer.core.instrument.Metrics;
import java.util.concurrent.TimeUnit;

public final class OperationalMetrics {
    private OperationalMetrics() {}

    public static void record(String name, String operation, long started) {
        Metrics.timer("platform." + name, "operation", operation)
                .record(System.nanoTime() - started, TimeUnit.NANOSECONDS);
    }
}
