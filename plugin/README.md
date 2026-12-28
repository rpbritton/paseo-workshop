# Paseo Workshop plugin

Registers running Workshop workshops on this daemon as SSH hosts.

Requires Paseo 0.21 or later and the `workshop` CLI in the daemon's `PATH`.

## What it does

Every 15 seconds it runs:

```sh
workshop list --global --no-headers
```

For each workshop it runs `workshop info <name>` in that project. A workshop is
registered only when it has the `paseo` SDK. The connection is:

```text
ssh://workshop@<workshop info hostname>?daemonPort=6767
```

If a workshop appears in `--global` but is not running, the registration is
disabled. If it disappears from `--global`, the plugin checks the workshop in
the stored project directory:

- status `stopped` → merely not running; keep disabled.
- status `off` (`workshop remove` preserves the definition) → removed; remove
  the host after 10 minutes.
- `workshop info` reports not found / not launched, or the project directory
  is gone → remove after 10 minutes.
- any other error → leave the registration untouched and retry.

`workshop info` must run with the project directory as cwd, so the project path
is stored in the host metadata (`workshop-project`). Registrations are keyed by
`workshop:<project-path>:<workshop>` and carry:

```text
managed-by=paseo-workshop
workshop-project=<absolute path>
workshop-name=<name>
workshop-hostname=<hostname>
workshop-state=ready|stopped|off|missing|no-paseo
```

## Why `workshop list --global`

It is the supported host-side view of all known workshop instances. It excludes
definition-only `Off` workshops, which is exactly why the plugin falls back to
`workshop info` in the stored project for registrations that disappear.

`Off` is a list label for a definition with no container; `workshop remove`
leaves the definition behind in this state. `Stopped` is the health status for
an instance that is not running. `workshop info` reports `stopped` for both, so
the plugin uses the project-scoped `workshop list` to distinguish a removed
workshop (`off`) from a stopped one.

## Settings

Under **Settings → Plugins → Paseo Workshop**:

- **Poll interval** — seconds between checks, 5–3600, default 15. Saved per host
  and applied without a daemon restart.
- **Refresh now** — runs one discovery/reconcile pass immediately.
- **Workshops** — lists workshops with plugin-managed hosts, with **Start
  workshop** / **Stop workshop** and **Enable host** / **Disable host** controls.
- **Reload** — refreshes the workshop list without waiting for the poll timer.

Disabling or enabling a host is a manual override and persists across workshop
state changes. A manually enabled host stays enabled even while its workshop is
stopped, so it shows as offline rather than disappearing. **Auto** removes the
override and returns the host to plugin management. Starting a stopped workshop
is useful from the desktop or phone: once it is ready, an auto-managed host is
registered or re-enabled.

## Install

Enable plugins on the daemon, then:

```sh
paseo plugin add git:rpbritton/paseo-workshop:plugin
```

There is no build step: the plugin has no runtime npm dependencies, so the
daemon does not need npm.

Or from this directory:

```sh
paseo plugin install "$PWD"
```

## Limits

- Removal grace is a constant (10 minutes); the poll interval is configurable.
- Start/stop runs the `workshop` CLI on the daemon host. It cannot create a
  workshop definition or manage a workshop whose project directory is gone.
- Only SSH transport, port 6767, and the `workshop` user.
- `workshop` and a Paseo CLI must be available on the daemon's `PATH`. Set
  `PASEO_CLI` to override the `paseo` command.
- The host daemon must itself be reachable by the app; registrations are created
  on the daemon the plugin runs on.
