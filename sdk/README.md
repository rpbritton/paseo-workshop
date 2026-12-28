# Paseo Workshop SDK

Run a [Paseo](https://paseo.sh) daemon inside a [Workshop](https://ubuntu.com/workshop) container.

The daemon listens only on the workshop loopback interface. The host reaches it
through the SSH access that Workshop already provisions for every workshop, so
there is no bridge port, daemon password, or host-side setup.

## Use

```yaml
# .workshop/dev.yaml
name: dev
base: ubuntu@24.04
sdks:
  - name: paseo
```

Launch or refresh the workshop:

```sh
workshop launch dev
```

`setup-project` prints the connection URI once the daemon is ready. Add it to
Paseo on the host, either in **Settings -> Add host -> Remote SSH** or with the
CLI:

```sh
paseo host add 'ssh://workshop@dev.<project>.wp?daemonPort=6767' --label dev
```

Use the hostname that `workshop info dev` reports. `setup-project` prints it when
the container can resolve its own DHCP name.

The desktop app lists the host as a routed (`Via`) host because it is registered
on the daemon the app is connected to.

## Architecture

See [docs/architecture.md](docs/architecture.md) for lifecycle, persistence, and
the host-side registration boundary.

## What it installs

- Node.js 22 (bundled from nodejs.org, checksum-verified at build time).
- `@getpaseo/cli` 0.21.1, pinned.
- A `paseo.service` systemd unit running `paseo daemon run` as the `workshop`
  user with `PASEO_HOME=/home/workshop/.paseo` and
  `PASEO_LISTEN=127.0.0.1:6767`.
- A login-shell `PATH` entry so agents and terminals find `paseo`.

`save-state` stops `paseo.service` before refresh detaches the mount; the mount
is the persistence mechanism.

A `paseo-home` mount backs `~/.paseo` with a Workshop-managed host directory.
It survives workshop refresh and SDK updates, so Paseo settings, workspaces,
sessions, and worktrees are not lost when the container is rebuilt. Like omp's
`omp-home`, it is per workshop and starts empty for a newly created workshop.

When the SDK switches to the Paseo snap, that wrapper defaults `PASEO_HOME` to
`~/snap/paseo/common/paseo`. Retarget the `paseo-home` mount then, or set
`PASEO_HOME=/home/workshop/.paseo` in the unit to keep using this mount.

## Registration is host-side

A Workshop SDK runs inside the container and cannot run commands on the host,
register a Paseo host, or edit host configuration. Registration is therefore a
host action:

- paste the printed SSH URI once, or
- use a host-side registrar that reads Workshop metadata and runs `paseo host add`.

The SDK deliberately does not open a bridge port or set a daemon password. The
SSH tunnel is the transport and the authentication boundary.

## Paseo snap

The daemon is installed from npm until a `paseo` snap is published. Once it is,
`setup-base` can install the snap and point the unit at `/snap/bin/paseo`; the
npm path remains the default until then.

## Development

```sh
cd sdk
sdkcraft pack
sdkcraft try
```

Requirements: Workshop (LXD 6.8+ for the SDKcraft build/try workflow).
