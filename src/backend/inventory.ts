function rows(value: unknown): Record<string, unknown>[] {
  if (
    !Array.isArray(value) ||
    !value.every((row) => row && typeof row === "object" && !Array.isArray(row))
  )
    throw new Error("Invalid inventory");
  return value;
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.slice(0, 200) : null;
}

function number(value: unknown) {
  const n =
    typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value)
      ? Number(value)
      : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function boolean(value: unknown) {
  return typeof value === "boolean" ? value : null;
}

type Port = {
  device: string | null;
  port: number | null;
  name: string | null;
  mode: string | null;
  enabled: boolean | null;
  watts: number | null;
};

export function inventory(
  site: string,
  deviceData: unknown,
  clientData: unknown,
) {
  const poe: Port[] = [];
  const names = new Map<string, string>();
  const devices = rows(deviceData)
    .filter((d) => d.type === "uap" || d.type === "usw")
    .map((d) => {
      const mac = text(d.mac);
      const name = text(d.name) ?? text(d.hostname) ?? mac;
      if (mac && name) names.set(mac.toLowerCase(), name);
      if (d.type === "usw" && d.port_table != null) {
        for (const port of rows(d.port_table)) {
          const watts = number(port.poe_power);
          const mode = text(port.poe_mode);
          const enabled = boolean(port.poe_enable);
          if (!(
            (number(port.poe_caps) ?? 0) > 0 ||
            port.port_poe === true ||
            enabled === true ||
            (watts ?? 0) > 0 ||
            (mode && mode !== "off")
          ))
            continue;
          poe.push({
            device: name,
            port: number(port.port_idx),
            name: text(port.name),
            mode,
            enabled,
            watts,
          });
        }
      }
      return {
        type: d.type === "uap" ? "ap" : "switch",
        name,
        model: text(d.model),
        mac,
        ip: text(d.ip),
        state: number(d.state),
        clients: number(d.num_sta),
      };
    });
  const clients = rows(clientData).map((c) => {
    const wired = boolean(c.is_wired);
    const parent = text(wired ? c.sw_mac : c.ap_mac);
    return {
      name: text(c.name) ?? text(c.hostname),
      mac: text(c.mac),
      ip: text(c.ip),
      device: parent ? (names.get(parent.toLowerCase()) ?? parent) : null,
      wired,
      ssid: text(c.essid),
      port: number(c.sw_port),
    };
  });
  return { site, devices, clients, poe };
}

export type Overview = ReturnType<typeof inventory>;

export function summary({ devices, clients, poe }: Overview) {
  return {
    accessPoints: devices.filter((d) => d.type === "ap").length,
    switches: devices.filter((d) => d.type === "switch").length,
    online: devices.filter((d) => d.state === 1).length,
    clients: clients.length,
    wired: clients.filter((c) => c.wired === true).length,
    wireless: clients.filter((c) => c.wired === false).length,
    poePorts: poe.length,
    poweredPorts: poe.filter((p) => (p.watts ?? 0) > 0).length,
    poeWatts: poe.some((p) => p.watts != null)
      ? Number(poe.reduce((sum, p) => sum + (p.watts ?? 0), 0).toFixed(2))
      : null,
  };
}
