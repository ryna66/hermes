FROM maven:3.10.3-eclipse-temurin-21-noble AS build
WORKDIR /build
COPY pom.xml .
COPY src ./src
RUN mvn -B -DskipTests package

FROM eclipse-temurin:21-jre-noble
WORKDIR /app
RUN useradd --system --user-group sih
COPY --from=build /build/target/core-platform-0.0.1-SNAPSHOT.jar /app/core.jar

ENV UPLOAD_DIR=/var/data/uploads
EXPOSE 10000
# Initialize the private upload directory after Render mounts its disk.
CMD ["sh", "-c", "install -d -m 0700 -o sih -g sih -- \"$UPLOAD_DIR\" && exec setpriv --reuid=sih --regid=sih --init-groups java -jar /app/core.jar --server.port=\"${PORT:-${SERVER_PORT:-10000}}\""]
