package app.careforall.api.config;

import app.careforall.api.insights.PatternConfig;
import app.careforall.api.insights.PatternDetector;
import java.time.Clock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class InsightsConfig {

    /** The one source of "now" for the API, so tests can fix it. */
    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    @Bean
    PatternDetector patternDetector() {
        return new PatternDetector(PatternConfig.defaults());
    }
}
