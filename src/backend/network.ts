import { once } from "node:events";
import { request, type IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { connect } from "node:tls";
import { resolveTarget } from "@termix-ssh/plugin-sdk/net-guard";
import { deviceSummary, inventory, summary } from "./inventory.js";

export class ControllerError extends Error {
  constructor(public readonly code: "pin" | "login" | "response") {
    super(code);
  }
}

interface Controller {
  host: string;
  localForward: boolean;
  port: number;
  pin: string;
  site: string;
  username: string;
  password: string;
}

export async function overview(target: Controller, summaryOnly: boolean) {
  const { host, localForward, port, pin, site, username, password } = target;
  const destination = localForward ? "127.0.0.1" : host;
  const { address } = await resolveTarget(destination, {
    allowPrivateHosts: [destination],
  });
  const authority = (isIP(host) === 6 ? "[" + host + "]" : host) + ":" + port;
  const headers: Record<string, string> = {
    host: authority,
    origin: "https://" + authority,
    accept: "application/json",
    "content-type": "application/json",
  };
  async function call(path: string, body?: string) {
    const signal = AbortSignal.timeout(10000);
    // A private certificate must match the saved leaf pin before any HTTP bytes leave this socket.
    const socket = connect({
      host: address,
      port,
      servername: isIP(host) ? undefined : host,
      minVersion: "TLSv1.2",
      rejectUnauthorized: false,
    });
    try {
      await once(socket, "secureConnect", { signal });
      const actual = socket
        .getPeerCertificate()
        ?.fingerprint256?.replaceAll(":", "")
        .toUpperCase();
      if (!actual || actual !== pin) throw new ControllerError("pin");
      const req = request({
        method: body ? "POST" : "GET",
        path,
        headers,
        createConnection: () => socket,
        signal,
      });
      const pending = once(req, "response", { signal });
      req.end(body);
      const [response] = (await pending) as [IncomingMessage];
      req.on("error", (error) => response.destroy(error));
      if (path === "/logout") return [];
      const login = path === "/api/login";
      if (response.statusCode !== 200)
        throw new ControllerError(login ? "login" : "response");
      let size = 0;
      const parts: Buffer[] = [];
      for await (const part of response) {
        size += part.length;
        if (size > 8 * 1024 * 1024) throw new ControllerError("response");
        parts.push(part);
      }
      const result = JSON.parse(Buffer.concat(parts).toString("utf8"));
      if (result?.meta?.rc !== "ok")
        throw new ControllerError(login ? "login" : "response");
      if (login) {
        const cookies = response.headers["set-cookie"]?.map(
          (item) => item.split(";", 1)[0],
        );
        if (!cookies?.some((cookie) => /^unifises=.+/.test(cookie)))
          throw new ControllerError("login");
        headers.cookie = cookies.join("; ");
      }
      return result.data;
    } finally {
      socket.destroy();
    }
  }
  await call(
    "/api/login",
    JSON.stringify({ username, password, remember: false }),
  );
  try {
    const base = "/api/s/" + site + "/stat/";
    if (summaryOnly) {
      const counts = deviceSummary(await call(base + "device"));
      return summary(counts, await call(base + "sta"));
    }
    return inventory(
      site,
      await call(base + "device"),
      await call(base + "sta"),
    );
  } finally {
    await call("/logout").catch(() => undefined);
  }
}
