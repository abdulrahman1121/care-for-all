package app.careforall.api.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings from application.yml (each can be overridden by an environment variable, see the file). */
@ConfigurationProperties(prefix = "careforall")
public record AppProperties(String environment, Firebase firebase, Cors cors) {

    public record Firebase(String projectId) {}

    public record Cors(List<String> allowedOrigins) {}

    public boolean isProd() {
        return "prod".equals(environment);
    }
}
