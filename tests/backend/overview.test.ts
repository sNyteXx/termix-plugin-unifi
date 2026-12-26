import { createServer as httpServer } from "node:http";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:https";
import type { AddressInfo, Server } from "node:net";
import express from "express";
import { afterEach, expect, it } from "vitest";
import { createMockCtx } from "@termix-ssh/plugin-sdk/testing";
import type { PluginManifest } from "@termix-ssh/plugin-sdk/manifest";
import manifestData from "../../manifest.json";
import { activate } from "../../src/backend/index.js";
import { deviceSummary, summary } from "../../src/backend/inventory.js";

const manifest = manifestData as unknown as PluginManifest;
const pem = execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:prime256v1",
    "-nodes",
    "-subj",
    "/CN=localhost",
    "-days",
    "1",
    "-keyout",
    "-",
    "-out",
    "-",
  ],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const pin = new X509Certificate(pem).fingerprint256;
const servers: Server[] = [];
async function listen(server: Server) {
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
});

async function setup({
  isAdmin = true,
  permission = true,
  reject = false,
  malformed = false,
} = {}) {
  const calls: string[] = [];
  const controller = express();
  controller.use(express.json());
  controller.use((req, res, next) => {
    calls.push(req.method + " " + req.path);
    if (req.url === "/api/login") {
      if (
        reject ||
        req.body?.username !== "reader" ||
        req.body?.password !== "fixture" ||
        req.headers.origin !== "https://" + req.headers.host
      )
        return res.status(403).send("private failure");
      res.set("Set-Cookie", [
        "unifises=ephemeral; Path=/; HttpOnly",
        "csrf_token=token; Path=/",
      ]);
    } else if (req.headers.cookie !== "unifises=ephemeral; csrf_token=token")
      return res.sendStatus(401);
    next();
  });
  controller.post("/api/login", (_req, res) =>
    res.json({ meta: { rc: "ok" }, data: [] }),
  );
  controller.get("/api/s/site_a/stat/device", (_req, res) =>
    res.json({
      meta: { rc: "ok" },
      data: [
        {
          type: "usw",
          state: 1,
          name: "Switch demo",
          mac: "switch-mac",
          unknown: "private",
          port_table: [
            {
              port_idx: 8,
              poe_mode: "auto",
              poe_enable: true,
              poe_power: "9.5",
            },
            { port_idx: 7, poe_caps: 1, poe_mode: "off", poe_enable: false },
            { port_idx: 6 },
          ],
        },
        { type: "uap", state: 0, name: "AP demo", mac: "ap-mac" },
        { type: "ugw" },
      ],
    }),
  );
  controller.get("/api/s/site_a/stat/sta", (_req, res) =>
    res.json({
      meta: { rc: "ok" },
      data: malformed
        ? {}
        : [
            {
              name: "WLAN device",
              is_wired: false,
              ap_mac: "ap-mac",
              essid: "Example",
              private: "private",
            },
            { is_wired: true, sw_mac: "switch-mac", sw_port: 8 },
          ],
    }),
  );
  controller.get("/logout", (_req, res) => res.redirect("/do-not-follow"));
  const port = await listen(createServer({ key: pem, cert: pem }, controller));
  const router = express.Router();
  const host = {
    id: 1,
    name: "Network",
    ip: "controller.invalid",
    port: 22,
    userId: "owner",
    tags: null,
    folder: null,
    authType: "none",
    username: "",
  };
  const mock = createMockCtx({
    pluginId: manifest.id,
    manifest,
    capabilities: manifest.capabilities,
    actor: "admin",
    accounts: [{ id: "admin", username: "tester", isAdmin }],
    permissions: permission ? ["unifi-manager.view"] : [],
    hosts: [host],
    protocolTargets: {
      "1:unifi": {
        host: { ...host, ownerUserId: "owner", jumpHosts: [] },
        shared: true,
        auth: {
          authType: "credential",
          username: "reader",
          password: "fixture",
          fields: {},
        },
      },
    },
    router: () => router,
    sandbox: true,
  });
  for (const [key, value] of Object.entries({
    enableUnifi: true,
    unifiPort: port,
    unifiSite: "site_a",
    unifiLocalForward: true,
    unifiFingerprint: pin,
  }))
    await mock.ctx.settings.setHost(1, key, value);
  activate(mock.ctx);
  const app = express()
    .use(express.json({ strict: false }))
    .use(router);
  const origin = await listen(httpServer(app));
  async function post(body: unknown = { hostId: 1 }) {
    const response = await fetch("http://127.0.0.1:" + origin + "/overview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  return { calls, mock, post };
}
it("reads selected fields over pinned TLS, links clients and ends its own session", async () => {
  const { post, calls, mock } = await setup();
  const { status, data } = await post();
  expect(status).toBe(200);
  expect(data.devices).toHaveLength(2);
  expect(data.clients.map((c: { device: string }) => c.device)).toEqual([
    "AP demo",
    "Switch demo",
  ]);
  expect(data.poe).toMatchObject([
    { port: 8, watts: 9.5, enabled: true },
    { port: 7, enabled: false, watts: null },
  ]);
  expect(calls).toEqual([
    "POST /api/login",
    "GET /api/s/site_a/stat/device",
    "GET /api/s/site_a/stat/sta",
    "GET /logout",
  ]);
  expect(JSON.stringify([data, mock.audits])).not.toMatch(
    /ephemeral|private|fixture/,
  );
  expect((await post()).status).toBe(429);
});
it("returns only aggregate counters for automation", async () => {
  const { post } = await setup();
  expect(await post({ hostId: 1, summaryOnly: true })).toEqual({
    status: 200,
    data: {
      accessPoints: 1,
      switches: 1,
      online: 1,
      clients: 2,
      wired: 1,
      wireless: 1,
      poePorts: 2,
      poweredPorts: 1,
      poeWatts: 9.5,
    },
  });
  expect(summary(deviceSummary([]), []).poeWatts).toBeNull();
});
it("counts without building detail rows and keeps unknown readings distinct from zero", () => {
  const privateFields = {
    get mac() {
      throw new Error("summary used an identifier");
    },
    get name() {
      throw new Error("summary used a name");
    },
  };
  const devices = deviceSummary([
    { type: "ugw", state: 1 },
    Object.assign(Object.create(privateFields), { type: "uap", state: "1" }),
    {
      type: "usw",
      port_table: [
        { poe_mode: "off" },
        { poe_enable: true },
        { port_poe: true, poe_power: "0" },
      ],
    },
  ]);
  expect(summary(devices, [privateFields, { is_wired: "false" }])).toEqual({
    accessPoints: 1,
    switches: 1,
    online: 1,
    clients: 2,
    wired: 0,
    wireless: 0,
    poePorts: 2,
    poweredPorts: 0,
    poeWatts: 0,
  });
  expect(() => deviceSummary([{ type: "usw", port_table: [null] }])).toThrow();
  expect(() => summary(devices, [{}, []])).toThrow();
});
it.each([{ permission: false }, { isAdmin: false }])(
  "requires permission and an administrator: %o",
  async (options) => {
    const { post, calls } = await setup(options);
    expect((await post()).status).toBe(403);
    expect(calls).toEqual([]);
  },
);
it("rejects untrusted input, disabled hosts, wrong pins and missing access before login", async () => {
  const { post, mock, calls } = await setup();
  expect((await post({ hostId: 2 })).status).toBe(404);
  for (const body of [
    null,
    {},
    { hostId: "1" },
    { hostId: 1, host: "example" },
    { hostId: 1, summaryOnly: "yes" },
  ])
    expect((await post(body)).status).toBe(400);
  for (const [key, value] of Object.entries({
    enableUnifi: false,
    unifiPort: 65536,
    unifiSite: "../other",
    unifiFingerprint: "",
  })) {
    const previous = await mock.ctx.settings.getHost(1, key);
    await mock.ctx.settings.setHost(1, key, value);
    expect((await post()).status).toBe(400);
    await mock.ctx.settings.setHost(1, key, previous);
  }
  await mock.ctx.settings.setHost(1, "unifiFingerprint", "00".repeat(32));
  expect(await post()).toEqual({ status: 502, data: { error: "pin" } });
  expect(calls).toEqual([]);
});
it("backs off after rejected credentials and never includes controller error text", async () => {
  const { post, calls } = await setup({ reject: true });
  expect(await post()).toEqual({ status: 502, data: { error: "login" } });
  expect((await post()).status).toBe(429);
  expect(calls).toEqual(["POST /api/login"]);
});
it("cleans up when station data is malformed", async () => {
  const { post, calls } = await setup({ malformed: true });
  expect((await post()).status).toBe(502);
  expect(calls.at(-1)).toBe("GET /logout");
});
