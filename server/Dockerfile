FROM eclipse-temurin:25-jdk AS build
WORKDIR /workspace

COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN chmod +x mvnw && ./mvnw -B dependency:go-offline

COPY src src
RUN ./mvnw -B package -DskipTests && cp target/server-*.jar /workspace/app.jar

FROM eclipse-temurin:25-jre
WORKDIR /app

ENV SPRING_PROFILES_ACTIVE=prod
ENV VEIL_ATTACHMENTS_DIR=/var/lib/veil/attachments

RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && addgroup --system veil && adduser --system --ingroup veil veil \
    && mkdir -p /var/lib/veil/attachments \
    && chown -R veil:veil /app /var/lib/veil

COPY --from=build --chown=veil:veil /workspace/app.jar /app/app.jar

USER veil
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
    CMD ["sh", "-c", "curl -fsS http://127.0.0.1:8080/api/v1/health | grep -q UP"]

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
