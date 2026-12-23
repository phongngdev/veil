{ pkgs }:
let
  command = name: text: pkgs.writeShellApplication {
    inherit name;
    text = ''
      repo_root="$(git rev-parse --show-toplevel)"
      cd "$repo_root"
      ${text}
    '';
  };

  compose = action: ''exec docker compose -f infra/compose.yaml ${action} "$@"'';
in
[
  (command "vdev" ''
    exec ${pkgs.process-compose}/bin/process-compose up --no-server -f nix/process-compose.yaml "$@"
  '')
  (command "vweb" ''
    cd client/web
    exec pnpm start "$@"
  '')
  (command "vserver" ''
    cd server
    SPRING_PROFILES_ACTIVE="''${SPRING_PROFILES_ACTIVE:-dev}" exec ./mvnw spring-boot:run "$@"
  '')
  (command "vmobile" ''
    cd client/mobile
    exec flutter run "$@"
  '')
  (command "vdesktop" ''
    cd client/desktop
    unset ELECTRON_RUN_AS_NODE
    VEIL_DESKTOP_URL="''${VEIL_DESKTOP_URL-http://localhost:4200}" exec electron . "$@"
  '')
  (command "vup" (compose "up -d"))
  (command "vdown" (compose "stop"))
  (command "vlogs" (compose "logs -f"))
  (command "vinstall" ''
    (cd client/web && pnpm install --frozen-lockfile)
    (cd client/mobile && flutter pub get)
    (cd server && ./mvnw dependency:go-offline)
  '')
  (command "vcheck" ''
    (cd client/web && pnpm build)
    (cd client/mobile && flutter analyze)
    (cd server && ./mvnw compile)
  '')
  (command "vtest" ''
    (cd client/web && pnpm test --watch=false)
    (cd client/mobile && flutter test)
    (cd server && ./mvnw test)
  '')
  (command "vformat" ''
    (cd client/web && pnpm exec prettier --write src)
    (cd client/mobile && dart format lib test)
  '')
  (pkgs.writeShellApplication {
    name = "vhelp";
    text = ''
      cat <<'HELP'
      vdev       Run web and server together
      vweb       Start Angular
      vserver    Start Spring Boot
      vmobile    Run Flutter on a device (e.g. vmobile -d <device>)
      vdesktop   Run Electron desktop client (defaults to http://localhost:4200)
      vup        Start local PostgreSQL and Redis
      vdown      Stop PostgreSQL and Redis
      vlogs      Follow infrastructure logs (e.g. vlogs postgres)
      vinstall   Install web, mobile, and server dependencies
      vcheck     Build web, analyze Dart, and compile Java
      vtest      Run web, mobile, and server tests once
      vformat    Format web source and Dart source and tests
      vhelp      Show this help
      HELP
    '';
  })
]
