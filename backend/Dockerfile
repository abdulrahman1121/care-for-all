# Container image for the CareForAll API (Java 25, Spring Boot). Build from the backend/ folder:
#   docker build -t careforall-api backend
#
# Stage 1 builds the jar with the project's own Maven wrapper. Stage 2 is a slim runtime with only the jar.
# The dependency download is its own layer, so a code-only change does not download everything again.
FROM eclipse-temurin:25-jdk AS build
WORKDIR /build
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN ./mvnw -B -q dependency:go-offline
COPY src src
RUN ./mvnw -B -q package -DskipTests

FROM eclipse-temurin:25-jre
# Never run as root inside the container.
RUN groupadd --system app && useradd --system --gid app --no-create-home app
WORKDIR /app
COPY --from=build /build/target/careforall-api-0.1.0.jar app.jar
USER app
# "prod" makes the service refuse to start if a Firebase EMULATOR variable is set (the emulator accepts unsigned
# tokens). To run this image against local emulators, override it: -e CAREFORALL_ENV=local
ENV CAREFORALL_ENV=prod
# Required at run time, never baked into the image:
#   FIREBASE_PROJECT_ID, CAREFORALL_CORS_ORIGINS, and credentials (GOOGLE_APPLICATION_CREDENTIALS or the host's own identity)
EXPOSE 8081
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "app.jar"]
