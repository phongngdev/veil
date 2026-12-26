# Run `just` from anywhere inside the repository to list commands.

[private]
default:
    @just --list

# Run web and server together in Process Compose
dev *args:
    process-compose up --no-server -f nix/process-compose.yaml {{args}}

# Start Angular (e.g. just web --port 4300)
web *args:
    cd client/web && pnpm start {{args}}

# Start Spring Boot (defaults to dev profile)
server *args:
    cd server && SPRING_PROFILES_ACTIVE="${SPRING_PROFILES_ACTIVE:-dev}" ./mvnw spring-boot:run {{args}}

# Run Flutter on a device (e.g. just mobile -d <device>)
mobile *args:
    cd client/mobile && flutter run {{args}}

# Run Electron desktop client (defaults to http://localhost:4200)
desktop *args:
    cd client/desktop && env -u ELECTRON_RUN_AS_NODE VEIL_DESKTOP_URL="${VEIL_DESKTOP_URL-http://localhost:4200}" pnpm exec electron . {{args}}

# Start local PostgreSQL, Redis, and Coturn
up *args:
    docker compose -f infra/compose.yaml up -d {{args}}

# Stop local PostgreSQL, Redis, and Coturn
down *args:
    docker compose -f infra/compose.yaml stop {{args}}

# Follow infrastructure logs (e.g. just logs postgres)
logs *args:
    docker compose -f infra/compose.yaml logs -f {{args}}

# Install web, desktop, mobile, and server dependencies
install:
    cd client/web && pnpm install --frozen-lockfile
    cd client/desktop && pnpm install
    cd client/mobile && flutter pub get
    cd server && ./mvnw dependency:go-offline

# Build web, analyze Dart, and compile Java
check:
    cd client/web && pnpm build
    cd client/mobile && flutter analyze
    cd server && ./mvnw compile

# Run web, mobile, and server tests once
test:
    cd client/web && pnpm test --watch=false
    cd client/mobile && flutter test
    cd server && ./mvnw test

# Format web source and Dart source and tests
format:
    cd client/web && pnpm exec prettier --write src
    cd client/mobile && dart format lib test
