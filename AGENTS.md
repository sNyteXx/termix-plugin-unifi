# UniFi Manager

Read `node_modules/@termix-ssh/plugin-sdk/PLUGIN-GUIDE.md` before editing. The plugin uses SDK 2.9.0. All UI strings belong in English and German.

- Keep authorization in the route, real host credentials in Termix and the exact TLS certificate check before the first HTTP write on each socket.
- The standalone Network API flow in `src/backend/network.ts` signs in once, reads device and station statistics, then attempts logout. Keep targets and paths independent of request data.
- Return only projected fields. Automation summaries contain no client identifiers. Never put real inventory, pins, logins or cookies into fixtures, logs or docs.
- Test against the ephemeral local HTTPS controller, never a production site. Run `npm test`, `npm run typecheck`, `npm run validate`, `npm run format:check`, `npx termix-plugin migrations --check`, `npm run build` and `npm run pack`. Keep `authz.json`, OpenAPI, docs and changelog in sync.
