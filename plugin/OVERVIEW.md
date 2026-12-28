# Paseo Workshop

Paseo Workshop connects a Paseo daemon to the workshops running on the same
host. It finds running workshops, registers those that contain the Paseo SDK as
SSH hosts, and keeps the host registry in step as workshops are stopped,
refreshed, or removed. The Paseo app then shows each workshop as a connected
host, with its own projects, workspaces, and agents.

## How it works

By default, every 15 seconds the plugin runs `workshop list --global`, then
`workshop info` for each workshop. It registers only workshops whose installed SDKs include
`paseo`, using the SSH access Workshop already provides:

```text
ssh://workshop@<workshop info hostname>?daemonPort=6767
```

A stopped workshop is left registered but disabled. A workshop removed from its
project (`Off`), or whose definition is gone, is removed after a 10-minute grace
period. Registrations live on the
daemon the plugin is installed on; they are keyed by project and workshop and
recorded in host metadata.

## Setup

The daemon needs `workshop` and a Paseo CLI available on its `PATH`. Set
`PASEO_CLI` to override the `paseo` command. Workshop must already provision SSH
access to the workshop, which it does by default.

No bridge port or daemon password is used. The workshop daemon listens on
loopback only, and the host reaches it through Workshop's SSH transport.

## Settings

- **Poll interval**: seconds between checks, default 15, range 5 to 3600.
- **Refresh now**: runs one discovery and registration pass immediately.
- **Workshops**: lists Paseo workshops with start/stop and host enable/disable
  controls. This makes it possible to start a stopped workshop from the app,
  including on a phone. Host enable and disable are manual overrides: a disabled
  host stays disabled, and an enabled host stays enabled even while its workshop
  is stopped. Auto returns a host to plugin management.

## Limits

- One registration per workshop. Start/stop uses the host's `workshop` CLI; it
  cannot create a workshop definition.
- A workshop that is stopped is disabled, not removed.
- Running `workshop remove` (which leaves the definition `Off`) or deleting the
  definition removes its registration after the grace period.
- The plugin manages the daemon's connected-host registry. Removing an entry
  from the Paseo app's own host list is separate.
- Multiple workshops have separate Paseo daemons and separate state.
