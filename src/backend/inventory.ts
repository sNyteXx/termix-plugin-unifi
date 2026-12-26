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

function devicesAtSite(data: unknown) {
  return rows(data).filter((d) => d.type === "uap" || d.type === "usw");
}

function ports(device: Record<string, unknown>) {
  return device.type === "usw" && device.port_table != null
    ? rows(device.port_table)
    : [];
}

// undefined skips non-PoE ports. null counts a port without a reading.
function power(port: Record<string, unknown>) {
  const watts = number(port.poe_power);
  const mode = text(port.poe_mode);
  if (
    (number(port.poe_caps) ?? 0) > 0 ||
    port.port_poe === true ||
    port.poe_enable === true ||
    (watts ?? 0) > 0 ||
    (mode && mode !== "off")
  )
    return watts;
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
  const devices = devicesAtSite(deviceData).map((d) => {
    const mac = text(d.mac);
    const name = text(d.name) ?? text(d.hostname) ?? mac;
    if (mac && name) names.set(mac.toLowerCase(), name);
    for (const port of ports(d)) {
      const watts = power(port);
      if (watts === undefined) continue;
      poe.push({
        device: name,
        port: number(port.port_idx),
        name: text(port.name),
        mode: text(port.poe_mode),
        enabled: boolean(port.poe_enable),
        watts,
      });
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

export function deviceSummary(data: unknown) {
  const devices = devicesAtSite(data);
  let accessPoints = 0,
    online = 0,
    poePorts = 0,
    poweredPorts = 0;
  let total: number | null = null;
  for (const device of devices) {
    if (device.type === "uap") accessPoints++;
    if (number(device.state) === 1) online++;
    for (const port of ports(device)) {
      const watts = power(port);
      if (watts === undefined) continue;
      poePorts++;
      if (watts === null) continue;
      if (watts > 0) poweredPorts++;
      total = (total ?? 0) + watts;
    }
  }
  return {
    accessPoints,
    switches: devices.length - accessPoints,
    online,
    poePorts,
    poweredPorts,
    poeWatts: total === null ? null : Number(total.toFixed(2)),
  };
}

export function summary(
  devices: ReturnType<typeof deviceSummary>,
  data: unknown,
) {
  const clients = rows(data);
  let wired = 0,
    wireless = 0;
  for (const client of clients) {
    if (client.is_wired === true) wired++;
    else if (client.is_wired === false) wireless++;
  }
  return {
    ...devices,
    clients: clients.length,
    wired,
    wireless,
  };
}
