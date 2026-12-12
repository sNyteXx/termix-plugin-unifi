import {
  useTranslation,
  usePermission,
  type HostEditorSectionProps,
  type HostProtocolAuthForm,
} from "@termix-ssh/plugin-sdk/frontend";
import {
  PANEL,
  SelectField,
  TextField,
  NumberField,
  SwitchRow,
  NoticePanel,
} from "@termix-ssh/plugin-sdk/ui";

type Bag = Record<string, Record<string, unknown>>;

export function Editor({
  form,
  updateForm,
  credentials = [],
}: HostEditorSectionProps) {
  const { t } = useTranslation();
  const canEdit = usePermission("admin.plugins.manage");
  if (!canEdit) return <NoticePanel title={t("error.denied")} />;
  const settings = form?.pluginSettings?.["unifi-manager"] ?? {};
  function set(key: string, value: unknown) {
    updateForm((current) => {
      const all = current.pluginSettings as Bag | undefined;
      return {
        pluginSettings: {
          ...all,
          "unifi-manager": { ...all?.["unifi-manager"], [key]: value },
        },
      };
    });
  }
  function login(credentialId: string) {
    const unifi: HostProtocolAuthForm = {
      authType: "credential",
      credentialId,
      username: "",
      password: "",
      fields: {},
    };
    updateForm((current) => ({
      protocolAuth: { ...(current.protocolAuth as Bag), unifi },
    }));
  }
  const choices = credentials as {
    id: number | string;
    name: string;
    authType?: string;
  }[];
  return (
    <div className={PANEL.section}>
      <SelectField
        label={t("settings.credential")}
        placeholder={t("settings.select")}
        options={choices
          .filter((c) => !c.authType || c.authType === "password")
          .map((c) => ({ value: String(c.id), label: c.name }))}
        value={String(form?.protocolAuth?.unifi?.credentialId ?? "")}
        onChange={login}
      />
      <div className="grid gap-3 md:grid-cols-2">
        <TextField
          label={t("settings.site")}
          hint={t("settings.siteHint")}
          value={settings.unifiSite ?? "default"}
          onChange={(v) => set("unifiSite", v)}
        />
        <NumberField
          label={t("settings.port")}
          min={1}
          max={65535}
          value={settings.unifiPort ?? 8443}
          onChange={(v) => set("unifiPort", v)}
        />
      </div>
      <SwitchRow
        label={t("settings.forward")}
        description={t("settings.forwardHint")}
        checked={settings.unifiLocalForward === true}
        onChange={(v) => set("unifiLocalForward", v)}
      />
      <TextField
        mono
        label={t("settings.fingerprint")}
        hint={t("settings.pinHint")}
        value={settings.unifiFingerprint ?? ""}
        onChange={(v) => set("unifiFingerprint", v.trim())}
      />
    </div>
  );
}
