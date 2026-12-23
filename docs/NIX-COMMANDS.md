# Veil Nix Commands

Enter the shell with `nix develop` from the repository root. The commands work from any directory inside the checkout. The existing `.envrc` loads the same shell when using direnv.

Run `vinstall` on a fresh checkout. Backend and infrastructure commands need Docker with Compose. Flutter needs a configured device or emulator.

| Command | What it does |
| --- | --- |
| `vdev` | Runs Angular and Spring Boot together in Process Compose. Use its terminal UI to view logs and stop the session. |
| `vweb` | Starts Angular. Try `vweb --port 4300` to use another port. |
| `vserver` | Starts Spring Boot, which starts PostgreSQL and Redis through Docker Compose. |
| `vmobile` | Starts Flutter. Use `vmobile -d <device>` to select a device. |
| `vdesktop` | Starts the Electron desktop client against `http://localhost:4200` (set `VEIL_DESKTOP_URL=""` after `pnpm build` for standalone mode). |
| `vup` | Starts local PostgreSQL and Redis in the background. |
| `vdown` | Stops PostgreSQL and Redis and preserves their data volumes. |
| `vlogs` | Follows infrastructure logs. Use `vlogs postgres` for PostgreSQL alone. |
| `vinstall` | Installs web and Flutter dependencies and warms the Maven dependency cache. |
| `vcheck` | Builds Angular, analyzes Dart, and compiles Java. |
| `vtest` | Runs Angular, Flutter, and Maven tests once. |
| `vformat` | Formats Angular source with Prettier and Dart source and tests with `dart format`. |
| `vhelp` | Prints the command list. |

Spring Boot leaves Compose services running when it exits. Run `vdown` after stopping `vdev` or `vserver` when you are done with the database and cache.
