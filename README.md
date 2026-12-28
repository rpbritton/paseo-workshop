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

Version bumps in `sdk/VERSION` or `plugin/package.json` release the corresponding
component and create its tag. Plugin releases also open an update submission in
`getpaseo/plugins`; set the `PLUGIN_REGISTRY_TOKEN` repository secret with
`issues: write` access there. See `.github/workflows/`.
