---
title: UniFi Manager
order: 1
---

# Read a UniFi Network site

Use a standalone UniFi Network controller with local password sign-in. UniFi OS gateways, cloud sign-in and multi-factor challenges use different login flows and are unsupported. Create a local controller account with read-only access to the site and save it as a password credential in Termix.

## Connect a controller

1. As a Termix administrator, open the saved controller host and enable **UniFi Network**.
2. On the UniFi tab select the saved credential. Set **Site ID** to the site slug after `/manage/` and **HTTPS port** to the controller port.
3. If an existing forward on the Termix server reaches the controller, turn on **Use an existing local forward** and enter its local port instead. The plugin connects to the server's IPv4 loopback address in this mode. It never creates or reconfigures a tunnel. Without that switch it connects directly to the saved host address. It does not open a jump chain.
4. Verify the SHA-256 fingerprint of the **leaf** certificate through an independent, trusted channel. Paste the 64 hexadecimal digits, with or without colon separators. For example, on a trusted controller with an exported PEM certificate, run `openssl x509 -in controller.pem -noout -fingerprint -sha256`. Save the host. A renewed certificate needs a new, independently verified pin.
5. In **UniFi Manager** choose the host and click **Read site**. The tab keeps one snapshot. Refresh it manually. A failed login pauses requests for one minute. Check the credential first.

**Access points & switches** shows the controller's state and client count per device. **Clients** shows the associated AP or switch and, where available, the SSID or port. **PoE ports** shows capable ports and measured power. A dash means no value was reported. A configured mode alone does not establish that a device is drawing power.

## Automation

Send a signed-in request or a Termix API key to `POST /plugin-api/unifi-manager/overview`. The caller must be an administrator, have `unifi-manager.view` and be able to connect to the host. Only the host ID and an optional boolean are accepted.

```json
{ "hostId": 1, "summaryOnly": true }
```

With `summaryOnly`, the result contains counts for `accessPoints`, `switches`, `online` (APs and switches in state 1), `clients`, `wired`, `wireless`, `poePorts`, `poweredPorts` (measured above zero) and the sum of available readings as `poeWatts`. A missing reading is excluded. No readings gives `null`. Unknown client connections count only toward the total. Use this mode for model integrations.

Both modes read the device and client lists from the controller. In summary mode the plugin counts the devices before requesting the clients and skips the detail view and name index.

The full view contains `site`, `devices`, `clients` and `poe`. Treat names, SSIDs, IP and MAC addresses as private. Neither mode returns credentials, session cookies or raw controller responses.

The plugin reads only its own host login. It needs direct socket access for certificate pinning, user lookup to verify administrator status, host access checks, a private HTTP route and a UI surface. The login and logout affect only the temporary controller session. No background polling runs.
