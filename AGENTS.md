# Repository Guidelines

## Project Structure

- `client/web/` is the Angular and Tailwind CSS client. Application code and colocated tests live in `src/app/`, global styles in `src/styles.css`, and static assets in `public/`.
- `client/mobile/` is the Flutter client. Dart code lives in `lib/`, widget tests in `test/`, and launcher assets in the Android and iOS platform directories.
- `server/` is the Java 25 Spring Boot backend. Find application code in `src/main/java/`, configuration in `src/main/resources/`, and tests in `src/test/java/`.
- `infra/compose.yaml` defines local PostgreSQL and Redis services.

## Build, Test, and Development

On x86-64 Linux, run `nix develop` from the repository root, then use `vhelp` to list the Veil commands. Use `vinstall` for initial setup, `vdev` to run web and server together, and `vmobile` to launch Flutter on a device. See [Nix commands](docs/NIX-COMMANDS.md) for the full list.

Run the commands below from their component directories when working on a single component.

| Directory | Commands |
| --- | --- |
| `client/web` | `pnpm install` installs dependencies, `pnpm start` serves the app, `pnpm build` builds production assets, and `pnpm test` runs unit tests. |
| `client/mobile` | `flutter pub get` installs dependencies, `flutter run` launches on a device or emulator, `flutter analyze` checks Dart code, and `flutter test` runs tests. |
| `server` | `./mvnw spring-boot:run` starts the backend and its Compose services using Docker. `./mvnw test` runs tests and `./mvnw package` builds the JAR. |

## Coding Style and Naming

Use two spaces and single quotes in TypeScript. Format web changes with Prettier and follow the Angular conventions in `client/web/AGENTS.md`. Use `dart format` for Dart and name Dart files in `snake_case`. Match the existing tab indentation in Java and keep classes under the `dev.phongng.veil` package hierarchy.

## Testing

Use Angular TestBed and Vitest in colocated `*.spec.ts` files, Flutter's `flutter_test` in `test/*_test.dart`, and JUnit Jupiter with Spring Boot in `src/test/java/**/*Tests.java`. Cover changed behavior in the relevant suite. The checked-in configuration defines no minimum coverage threshold.

## Commits and Pull Requests

Git history contains only `Initial commit`. Use short, descriptive commit subjects. In PRs, summarize the change, list the checks you ran, link related issues where applicable, and include screenshots for visible UI changes.

## Project Documentation

- `docs/ROADMAP.md` defines project milestones, development priorities, and planned releases.
- `docs/REQUIREMENTS.md` defines functional and non-functional requirements.
- `docs/fix/` contains documented solutions to previously resolved issues.
- Consult relevant documentation before implementing features or investigating bugs.
- Do not change project scope, requirements, or architectural decisions without explicit approval.

## Bug Fix Documentation

- Search `docs/fix/` for existing solutions before investigating an issue.
- Document significant bug fixes, recurring issues, and environment-specific problems after verifying their resolutions.
- Use descriptive filenames in `kebab-case`.
- Include the following information in each document:
  - Context
  - Symptoms
  - Root cause
  - Resolution
  - Verification
  - References, if applicable
- Update existing documentation rather than creating duplicate entries.
- Do not document unverified assumptions as confirmed solutions.

## Development Workflow

- Follow the current milestone defined in `docs/ROADMAP.md`.
- Keep changes focused on the requested task.
- Avoid unrelated refactoring or unnecessary dependencies.
- Run relevant tests and validation checks after making changes.
- Update milestone checklists only when the corresponding functionality has been implemented and verified.

## Testing Guidelines

- Keep automated testing simple, focused, and proportional to the changes.
- Prefer targeted tests over running the entire test suite.
- Avoid excessive test cases for straightforward functionality.
- Do not introduce unnecessary mocking or complex testing infrastructure.
- Do not run full test suites, integration tests, end-to-end tests, or load tests unless explicitly requested.
- Leave interactive and runtime verification to the developer unless explicitly requested.
- Clearly report any checks that were skipped and provide concise manual verification steps when necessary.

## Agent Skills

- Use the `modern-web-guidance` skill when implementing or modifying web frontend features in `client/web/`.
