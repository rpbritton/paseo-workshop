# Paseo Workshop

Run [Paseo](https://paseo.sh) inside [Workshop](https://ubuntu.com/workshop)
containers.

- `sdk/` — Workshop SDK `paseo`: runs a Paseo daemon in the workshop, reachable
  over Workshop's SSH access.
- `plugin/` — Paseo plugin `paseo-workshop`: registers running workshops on the
  host daemon automatically.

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
paseo plugin add git:rpbritton/paseo-workshop:plugin
```

The SDK prints the SSH address; the plugin registers it for you. Either path
works, and manual registration remains available.

## Docs

- [SDK usage](sdk/README.md)
- [SDK architecture and persistence](sdk/docs/architecture.md)
- [Plugin overview](plugin/OVERVIEW.md)
- [Plugin behavior and setup](plugin/README.md)

Pushing or creating an `sdk-vX.Y.Z` or `plugin-vX.Y.Z` tag uploads the
artifact and, for plugins, opens an update issue in `getpaseo/plugins`. The
workflows do not create GitHub Releases. Set `PLUGIN_REGISTRY_TOKEN` with
`issues: write` access there. See `.github/workflows/`.
