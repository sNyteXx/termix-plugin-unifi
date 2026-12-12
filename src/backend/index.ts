import type { Router } from "express";
import type { PluginContext } from "@termix-ssh/plugin-sdk/backend";
import { isIP } from "node:net";
import { ControllerError, overview } from "./network.js";
import { summary } from "./inventory.js";

export function activate(ctx: PluginContext) {
  const router = ctx.http.router<Router>();
  const nextLogin = new Map<number, number>();
  /**
   * @openapi
   * /plugin-api/unifi-manager/overview:
   *   post:
   *     summary: Read the configured UniFi site for one accessible host
   *     tags: [UniFi Manager]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             additionalProperties: false
   *             required: [hostId]
   *             properties:
   *               hostId: {type: integer, minimum: 1}
   *               summaryOnly: {type: boolean, default: false, description: Return counts and power only}
   *     responses:
   *       200:
   *         description: Site with devices, clients and PoE arrays, or anonymous counters for summaryOnly
   *       400:
   *         description: Invalid body or incomplete controller settings
   *       403:
   *         description: Requires an admin account, view permission and an allowed protocol login
   *       404:
   *         description: Host missing or inaccessible
   *       429:
   *         description: Request already running or login paused
   *       502:
   *         description: Certificate, controller, login or response error
   */
  router.post("/overview", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { hostId, summaryOnly = false } = req.body ?? {};
    try {
      const actor = ctx.currentActor();
      if (!actor || !(await ctx.rbac.has("view")))
        return res.status(403).json({ error: "denied" });
      const user = await ctx.users.get?.(actor);
      if (!user?.isAdmin || user.disabled)
        return res.status(403).json({ error: "denied" });
      if (
        !Number.isSafeInteger(hostId) ||
        hostId <= 0 ||
        typeof summaryOnly !== "boolean" ||
        Object.keys(req.body).some((k) => k !== "hostId" && k !== "summaryOnly")
      )
        return res.status(400).json({ error: "invalid" });
      if (!(await ctx.hosts.checkAccess(hostId, "connect")).hasAccess)
        return res.status(404).json({ error: "denied" });
      const [enabled, site, port, localForward, fingerprint] =
        await Promise.all([
          ctx.settings.getHost(hostId, "enableUnifi"),
          ctx.settings.getHost(hostId, "unifiSite"),
          ctx.settings.getHost<number>(hostId, "unifiPort"),
          ctx.settings.getHost(hostId, "unifiLocalForward"),
          ctx.settings.getHost(hostId, "unifiFingerprint"),
        ]);
      if (
        enabled !== true ||
        typeof site !== "string" ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(site) ||
        typeof port !== "number" ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        typeof localForward !== "boolean" ||
        typeof fingerprint !== "string" ||
        !/^(?:[a-f\d]{64}|(?:[a-f\d]{2}:){31}[a-f\d]{2})$/i.test(fingerprint)
      )
        return res.status(400).json({ error: "settings" });

      if ((nextLogin.get(hostId) ?? 0) > Date.now())
        return res.status(429).json({ error: "wait" });
      nextLogin.set(hostId, Infinity);
      let cooldown = 3000;
      try {
        const target = await ctx.credentials.resolveHostProtocol(
          hostId,
          "unifi",
        );
        if (!target || target.host.id !== hostId)
          return res.status(404).json({ error: "denied" });
        const { auth, host } = target;
        if (auth.authType !== "credential" || !auth.username || !auth.password)
          return res.status(400).json({ error: "credential" });
        if (
          !isIP(host.ip) &&
          !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host.ip)
        )
          return res.status(400).json({ error: "settings" });
        const data = await overview({
          host: host.ip,
          site,
          port,
          localForward,
          pin: fingerprint.replaceAll(":", "").toUpperCase(),
          username: auth.username,
          password: auth.password,
        });
        await ctx.audit.record({
          action: "unifi_overview",
          resourceType: "host",
          resourceId: String(hostId),
          details: summaryOnly ? "summary" : "inventory",
          success: true,
        });
        return res.json(summaryOnly ? summary(data) : data);
      } catch (error) {
        if (error instanceof ControllerError && error.code === "login")
          cooldown = 60000;
        throw error;
      } finally {
        nextLogin.set(hostId, Date.now() + cooldown);
      }
    } catch (error) {
      if (
        (error as { code?: string })?.code === "access-denied" ||
        (error as { code?: string })?.code === "access-required"
      )
        return res.status(403).json({ error: "denied" });
      return res.status(502).json({
        error: error instanceof ControllerError ? error.code : "controller",
      });
    }
  });
}
