import { useState } from "react";
import { Network } from "lucide-react";
import {
  useHosts,
  usePermission,
  useTranslation,
  usePluginApi,
  type TermixApp,
} from "@termix-ssh/plugin-sdk/frontend";
import {
  Button,
  DataTable,
  DataTableRow,
  EmptyState,
  LoadingState,
  NoticePanel,
  Pager,
  PanelFrame,
  PanelSearch,
  PanelShell,
  RefreshButton,
  TabStrip,
  ToolbarSelect,
  usePaged,
} from "@termix-ssh/plugin-sdk/ui";
import type { Overview } from "../backend/inventory";
import { Editor } from "./Editor";

const id = "unifi-manager";
const columns = {
  devices: ["type", "name", "state", "model", "ip", "mac", "clients"],
  clients: ["name", "ip", "mac", "device", "wired", "ssid", "port"],
  poe: ["device", "port", "name", "mode", "enabled", "watts"],
};
type View = keyof typeof columns;
type Row = Record<string, string | number | boolean | null>;

function Table({
  rows,
  view,
  query,
}: {
  rows: Row[];
  view: View;
  query: string;
}) {
  const { t } = useTranslation();
  function label(key: string, value: Row[string]) {
    if (value == null) return t("view.unknown");
    if (key === "state")
      return value === 1
        ? t("view.online")
        : value === 0
          ? t("view.offline")
          : t("view.state", { code: value });
    if (key === "type") return t("view." + value);
    if (typeof value === "boolean") return t(value ? "view.yes" : "view.no");
    return String(value);
  }
  const fields = columns[view];
  const search = query.trim().toLowerCase();
  const matches = search
    ? rows.filter((row) =>
        fields.some((key) =>
          label(key, row[key]).toLowerCase().includes(search),
        ),
      )
    : rows;
  const page = usePaged(matches, 50, search);
  if (!matches.length) return <EmptyState title={t("view.empty")} />;
  return (
    <>
      <DataTable aria-label={t("view." + view)}>
        <thead>
          <tr>
            {fields.map((field) => (
              <th key={field} scope="col">
                {t("column." + field)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {page.rows.map((row, index) => (
            <DataTableRow key={index}>
              {fields.map((field) => (
                <td key={field}>{label(field, row[field])}</td>
              ))}
            </DataTableRow>
          ))}
        </tbody>
      </DataTable>
      <Pager page={page.page} pages={page.pages} onPage={page.setPage} />
    </>
  );
}

function Inventory() {
  const { t } = useTranslation();
  const { hosts, loaded } = useHosts();
  const canRead = usePermission("view");
  const api = usePluginApi();
  const [selected, select] = useState("");
  const [snapshot, setSnapshot] = useState<{
    host: string;
    data: Overview;
    time: string;
  }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("devices");
  const [query, filter] = useState("");
  const options = hosts
    .filter((h) => h.pluginSettings?.[id]?.enableUnifi === true)
    .map((h) => ({ value: String(h.id), label: h.name || h.ip }));
  const host = options.some((h) => h.value === selected)
    ? selected
    : options[0]?.value;
  const data = snapshot?.host === host ? snapshot?.data : undefined;

  async function load() {
    if (!host || pending) return;
    setError("");
    setPending(true);
    setSnapshot(undefined);
    try {
      const result = await api.post<Overview>("/overview", {
        hostId: Number(host),
      });
      setSnapshot({
        host,
        data: result.data,
        time: new Date().toLocaleTimeString(),
      });
    } catch (reason) {
      const code = (reason as { response?: { data?: { error?: string } } })
        ?.response?.data?.error;
      setError(
        code &&
          [
            "settings",
            "denied",
            "credential",
            "pin",
            "login",
            "wait",
            "response",
          ].includes(code)
          ? code
          : "controller",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <PanelFrame>
      <PanelShell
        title={t("plugin.name")}
        icon={<Network className="size-4" />}
        status={
          data && t("view.status", { site: data.site, time: snapshot?.time })
        }
        actions={
          data &&
          canRead && <RefreshButton onClick={load} label={t("view.refresh")} />
        }
        toolbar={
          canRead &&
          loaded &&
          host && (
            <>
              <ToolbarSelect
                value={host}
                label={t("view.host")}
                options={options}
                disabled={pending}
                onChange={(value) => {
                  select(value);
                  setSnapshot(undefined);
                  setError("");
                  filter("");
                  setView("devices");
                }}
              />
              {data ? (
                <PanelSearch
                  value={query}
                  onChange={filter}
                  placeholder={t("view.search")}
                  title={t("view.search")}
                />
              ) : (
                <Button size="sm" onClick={load} disabled={pending}>
                  {t("view.load")}
                </Button>
              )}
            </>
          )
        }
        tabs={
          data &&
          canRead && (
            <TabStrip
              activeTab={view}
              onTabChange={(v) => {
                setView(v as View);
                filter("");
              }}
              tabs={(Object.keys(columns) as View[]).map((key) => ({
                id: key,
                label: t("view." + key),
                count: data[key].length,
              }))}
            />
          )
        }
      >
        {!canRead ? (
          <NoticePanel title={t("error.denied")} />
        ) : !loaded || pending ? (
          <LoadingState label={t("view.loading")} />
        ) : !host ? (
          <NoticePanel title={t("view.setup")} />
        ) : error ? (
          <div role="alert">
            <NoticePanel tone="warning" title={t("error." + error)} />
          </div>
        ) : data ? (
          <Table key={view} rows={data[view]} view={view} query={query} />
        ) : (
          <EmptyState title={t("view.choose")} />
        )}
      </PanelShell>
    </PanelFrame>
  );
}

export function activate(app: TermixApp) {
  const titleKey = "plugin.name";
  const icon = Network;
  app.registerHostProtocol({
    id: "unifi",
    settingKey: "enableUnifi",
    portKey: "unifiPort",
    defaultPort: 8443,
    titleKey,
    descriptionKey: "plugin.description",
    icon,
  });
  app.registerHostEditorSection({
    id: "unifi",
    group: "top",
    titleKey,
    icon,
    visible: (protocols) => !!protocols.enableUnifi,
    component: Editor,
  });
  app.registerTab(id, Inventory, {
    icon,
    titleKey,
    singleton: true,
    hostless: true,
  });
  app.registerRailItem({
    id,
    icon,
    titleKey,
    kind: "tab",
    permission: "view",
    promotable: true,
  });
}
