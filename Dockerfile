# --- build: Maven compila o Quarkus e o Quinoa instala o Node e compila o frontend ---
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml .
RUN mvn -B -q dependency:go-offline || true
COPY src src
# Build local (sem HTTPS): origens de pré-visualização; em produção definir origens HTTPS distintas.
ENV VITE_SITE_URL=http://localhost:10092 VITE_APP_ORIGIN=http://localhost:10090 VITE_LOCAL_PREVIEW=true
RUN mvn -B package -DskipTests

# --- runtime ---
FROM eclipse-temurin:21-jre
# Nas próximas fases entram aqui as ferramentas do servidor (LibreOffice, Ghostscript, qpdf, OCRmyPDF).
RUN useradd --system --uid 1001 app
WORKDIR /app
COPY --from=build --chown=1001 /build/target/quarkus-app/ /app/
USER 1001
EXPOSE 10090
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75"
CMD ["sh", "-c", "exec java $JAVA_OPTS -jar /app/quarkus-run.jar"]
