# UniFi Manager for Termix

Inspect a self-hosted UniFi Network site from Termix. Search access points, switches, active clients and per-port PoE readings. Each refresh uses a saved controller login and verifies a certificate pin first. The plugin never changes a device or a network setting.

Requires Termix 26.12.0 or later with plugin API 2.9 and a standalone UniFi Network controller with local password authentication.

## Install

1. In Termix open **Plugins → Registries → Add registry**. Paste
   `https://raw.githubusercontent.com/sNyteXx/termix-registry/main/snytexx/index.json` and verify key ID `dbd4cfde7466862c`.
2. From **Browse** install **UniFi Manager** and review the capabilities.
3. [Configure a host](docs/index.md) and open **UniFi Manager** from the sidebar.

## Develop

Use Node 24 and OpenSSL for the local test controller. Run `npm ci --ignore-scripts`, `npm test`, `npm run typecheck`, `npm run build`, `npm run validate` and `npm run pack`.

Apache-2.0. See [NOTICE](NOTICE) for bundled libraries. This is an independent plugin.
