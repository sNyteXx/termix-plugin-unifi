import { fireEvent, within } from "@testing-library/react";
import {
  checkFrameApp,
  checkFrameViews,
  renderWithApp,
} from "@termix-ssh/plugin-sdk/testing";
import type { PluginManifest } from "@termix-ssh/plugin-sdk/manifest";
import type { PluginApiClient } from "@termix-ssh/plugin-sdk/frontend";
import { expect, it, vi } from "vitest";
import * as plugin from "../../src/frontend";
import manifestData from "../../manifest.json";
import locales from "../../locales/en.json";
import german from "../../locales/translated/de_DE.json";

const manifest = manifestData as unknown as PluginManifest;
const options = {
  manifest,
  locales,
  isAdmin: true,
  permissions: ["unifi-manager.view"],
  hosts: [
    { id: "2", name: "Not configured", ip: "disabled.invalid", port: 22 },
    {
      id: "1",
      name: "Lab",
      ip: "lab.invalid",
      port: 22,
      pluginSettings: { "unifi-manager": { enableUnifi: true } },
    },
  ],
};

it("registers frame-safe surfaces and covers every label in both languages", async () => {
  expect(
    (await checkFrameApp(plugin, { manifest: manifestData })).problems,
  ).toEqual([]);
  const result = await checkFrameViews(plugin, {
    ...options,
    manifest: manifestData,
  });
  expect(result.refused).toEqual([]);
  expect(result.errors).toEqual([]);
  for (const key of Object.keys(locales) as (keyof typeof locales)[])
    expect(Object.keys(german[key]).sort()).toEqual(
      Object.keys(locales[key]).sort(),
    );
});
it("reads only after a click and filters client data without another login", async () => {
  const post = vi.fn().mockResolvedValue({
    data: {
      site: "test",
      devices: [{ type: "ap", name: "Test AP", state: 1 }],
      clients: [{ name: "Sample device" }],
      poe: [],
    },
  });
  const app = await renderWithApp(plugin, {
    ...options,
    api: { post } as unknown as PluginApiClient,
  });
  try {
    expect(app.registered.hostProtocols()).toEqual(["unifi"]);
    const root = within(app.renderTab("unifi-manager"));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(await root.findByText(locales.view.load));
    expect(await root.findByText("Test AP")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/overview", { hostId: 1 });
    fireEvent.click(root.getAllByText(locales.view.clients)[0]);
    expect(await root.findByText("Sample device")).toBeTruthy();
    fireEvent.change(root.getByPlaceholderText(locales.view.search), {
      target: { value: "nothing" },
    });
    expect(await root.findByText(locales.view.empty)).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    await app.deactivate();
  }
});
