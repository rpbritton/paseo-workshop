# Paseo Workshop

Paseo inside [Workshop](https://ubuntu.com/workshop) development environments.

- `sdk/` — the Workshop SDK `paseo`: installs and runs a Paseo daemon inside a
  workshop, listening on loopback. Hosts reach it over Workshop's existing SSH
  access.
- `plugin/` — the Paseo plugin `paseo-workshop`: discovers running workshops
  with `workshop list --global` and registers their daemons on the host daemon
  as SSH hosts.

## Quick start

```yaml
# .workshop/dev.yaml
name: dev
base: ubuntu@24.04
sdks:
  - name: paseo
```

```sh
workshop launch dev
```

The SDK prints the SSH address. Either add it manually in **Settings → Add host
→ Remote SSH**, or install the plugin on the host daemon:

```sh
paseo plugin add git:rpbritton/paseo-workshop:plugin
```

The plugin registers running workshops, disables the registration when a
workshop is stopped, and removes it when the workshop definition is gone.

## Reports

See `sdk/README.md` for the SDK contract and `plugin/README.md` for discovery
and lifecycle behavior.
