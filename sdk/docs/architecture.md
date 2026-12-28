# SDK architecture

## What the SDK installs

The `paseo` SDK bundles a pinned Node.js runtime and `@getpaseo/cli`, then runs
the daemon from a systemd unit as the `workshop` user.

The daemon uses:

```ini
PASEO_HOME=/home/workshop/.paseo
PASEO_LISTEN=127.0.0.1:6767
PASEO_RELAY_ENABLED=false
HOME=/home/workshop
```

It listens on loopback only. The host reaches it through the SSH certificate
and client configuration that Workshop provides for every workshop. No bridge
port or daemon password is involved.

## Lifecycle

Workshop runs SDK hooks at different points:

- `setup-base` runs as root before the project and plugin mounts are connected.
  It installs git if needed, writes the login-shell `PATH`, installs the unit,
  and enables it. It does not start the daemon.
- `setup-project` runs as the `workshop` user after `/project` and the SDK mounts
  are connected. It starts the daemon, waits for the listener, and prints the SSH
  registration URI.
- `save-state` runs as root before refresh disconnects interfaces. It stops
  `paseo.service` so open files under the mounted `~/.paseo` do not prevent
  LXD from detaching the path device.
- `check-health` reports whether the unit is active and port 6767 is listening.

The unit contains:

```ini
ConditionPathIsMountPoint=/home/workshop/.paseo
```

so it cannot start before the `paseo-home` mount is attached. On a later
`workshop start`, LXD mounts the device before init and the enabled unit starts
normally. On launch, refresh, or restore, `setup-project` starts it after mounts
are live.

## Persistence

The SDK declares:

```yaml
plugs:
  paseo-home:
    interface: mount
    workshop-target: /home/workshop/.paseo
```

Workshop auto-connects it to `system:mount` and allocates a host directory at:

```text
${XDG_DATA_HOME:-~/.local/share}/workshop/id/<project-id>/<workshop>/mount/paseo/paseo-home
```

This keeps Paseo state off the container rootfs, so `workshop refresh`, SDK
updates, and container rebuilds do not lose settings, workspaces, sessions, or
worktrees.

Scope:

- per workshop; simultaneous workshops do not share Paseo state;
- survives stop, start, refresh, and SDK updates;
- a removed or recreated workshop gets a fresh empty managed directory;
- a moved project directory gets a new project id and therefore a new directory.

The mount is the persistence mechanism, so no state is copied by hooks.
`save-state` exists only to stop the daemon before the mount is detached;
`restore-state` is not used. On a refresh from an SDK revision older than this
hook, stop `paseo.service` manually once before refreshing.

## Using a host-owned directory

Point the mount at a host path to keep state outside Workshop's managed tree:

```sh
workshop stop dev
workshop remount dev/paseo:paseo-home ~/.paseo-workshops/dev
workshop start dev
```

Use a dedicated path, not the host daemon's own `~/.paseo`. A remount survives
refresh and is not deleted by `workshop remove`, but the remount record belongs to
the workshop, so remount again after recreating it.

## Registration

The SDK cannot register itself on the host. Registration is one of:

- paste the URI printed by `setup-project`;
- run `paseo host add` manually;
- install the `paseo-workshop` plugin, which discovers workshops and manages the
  daemon's host registry.

## Switching to the Paseo snap

The current payload installs from npm. When the SDK switches to the Paseo snap,
its wrapper defaults `PASEO_HOME` to `~/snap/paseo/common/paseo`. Either retarget
the `paseo-home` mount to that path or keep
`PASEO_HOME=/home/workshop/.paseo` in the unit so the existing mount remains in
use.
