# ADR 0003: Docker-only toolchain

**Status:** accepted (project requirement), 2026-12-26

All building, testing, linting, packaging and data generation runs in containers. The host needs Docker and VS Code, nothing else.

- `compose.yaml` is the only entry point. Images are pinned by digest.
- Base images come from the public ECR mirror of the Docker official images, which needs no login.
- Generation and checks run with `network_mode: none`; only `catalog-fetch` and dependency installs use the network.
- Dependencies are locked, and at least seven days old when adopted.
- Editor tests run VS Code headless inside the container (`@vscode/test-electron` with Xvfb; `tools/vscode-test/run.ts`).

**Two exceptions:**

- Trying the extension by hand means installing the built `.vsix` in a VS Code on the host. Nothing is built there.
- Containers are Linux, but most users have Windows. So GitHub's Windows and Mac machines (job `vscode` in `ci.yml`, since 2026-12-29) run the tests of the workspace, of the server and in VS Code on the machine itself, with the `.vsix` that was built in a container. Nothing of this runs on a developer's computer.

**Runtime:** VS Code 1.151 (December 2026) embeds Node 24, so development uses Node 24. The minimum VS Code version is set in the first milestone.
