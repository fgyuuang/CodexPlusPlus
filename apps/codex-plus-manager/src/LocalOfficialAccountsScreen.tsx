import { useEffect, useState } from "react";
import { Copy, Download, Edit3, KeyRound, LogIn, Power, PowerOff, RefreshCw, RotateCcw, Save, Trash2, Upload, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AppSelect } from "./AppSelect";
import { Field, PageHeader } from "./ManagementPages";
import { isSuccessStatus, Toolbar } from "./app-shared";
import type { BackendSettings, CommandResult, Status } from "./app-types";
import { maskAccountName } from "./gateway-model";
import { t, tf } from "./i18n";
import { officialCreditText, officialUsageRows, officialUsageStatus } from "./official-usage";

type OfficialUsageWindow = {
  usedPercent: number | null;
  windowMinutes: number | null;
  resetsAt: number | null;
};

type OfficialUsageSnapshot = {
  fetchedAt: number;
  primary: OfficialUsageWindow | null;
  secondary: OfficialUsageWindow | null;
  credits: unknown;
  additionalRateLimits: unknown[];
  error: string | null;
};

export type OfficialAccount = {
  id: string;
  name: string;
  email: string;
  group: string;
  tags: string[];
  sort: number;
  enabled: boolean;
  status: string;
  chatgptAccountId: string;
  workspaceId: string;
  planType: string;
  createdAt: number;
  updatedAt: number;
  lastRefreshAt: number | null;
  lastUsedAt: number | null;
  usage: OfficialUsageSnapshot | null;
};

export type OfficialAccountsResult = CommandResult<{
  accounts: OfficialAccount[];
  activeAccountId: string;
  codexRunning: boolean;
  restartRequired: boolean;
}>;

export type OfficialLoginSessionResult = CommandResult<{
  loginId: string;
  method: "browser" | "device" | string;
  status: string;
  authUrl: string;
  verificationUrl: string;
  userCode: string;
  expiresAt: number;
  account: OfficialAccount | null;
  error: string | null;
}>;

type OfficialExperienceSourceKind =
  | "mainOfficial"
  | "directOfficial"
  | "cliOfficial"
  | "cliGeneral"
  | "relay"
  | "aggregate"
  | "legacyCustom";

type ModelCapabilityBinding = {
  routingSlug: string;
  capabilitySlug: string;
  sourceKind: OfficialExperienceSourceKind;
  sourceId: string;
  upstreamModel: string;
};

export type OfficialExperienceSettings = {
  enabled: boolean;
  followParentAccount: boolean;
  accountScheduleEnabled: boolean;
  accountScheduleOrder: string[];
  primaryOfficialAccountId: string;
  cliOfficialEnabled: boolean;
  cliOfficialLabel: string;
  cliGeneralEnabled: boolean;
  capabilityBindings: ModelCapabilityBinding[];
  sourceImageEndpoints: Record<string, { generationsUrl: string; editsUrl: string }>;
};

const defaultOfficialExperience: OfficialExperienceSettings = {
    enabled: false,
    followParentAccount: false,
    accountScheduleEnabled: false,
    accountScheduleOrder: [],
    primaryOfficialAccountId: "",
    cliOfficialEnabled: false,
    cliOfficialLabel: "官方账号 2",
    cliGeneralEnabled: false,
    capabilityBindings: [],
    sourceImageEndpoints: {},
};

export type OfficialAccountActions = {
  refreshOfficialAccounts: (silent?: boolean) => Promise<OfficialAccountsResult | null>;
  refreshOfficialModelCatalog: (silent?: boolean, force?: boolean) => Promise<CommandResult<Record<string, unknown>> | null>;
  startOfficialAccountLogin: (method: "browser" | "device", accountId?: string) => Promise<OfficialLoginSessionResult | null>;
  officialAccountLoginStatus: (loginId: string) => Promise<OfficialLoginSessionResult | null>;
  cancelOfficialAccountLogin: (loginId: string) => Promise<void>;
  updateOfficialAccount: (
    accountId: string,
    patch: Partial<Pick<OfficialAccount, "name" | "group" | "tags" | "sort" | "enabled">>,
  ) => Promise<OfficialAccountsResult | null>;
  refreshOfficialAccount: (accountId: string) => Promise<OfficialAccountsResult | null>;
  switchOfficialAccount: (accountId: string) => Promise<OfficialAccountsResult | null>;
  deleteOfficialAccount: (account: OfficialAccount) => Promise<void>;
  importOfficialAccounts: (password: string) => Promise<OfficialAccountsResult | null>;
  exportOfficialAccounts: (accountIds: string[], password: string) => Promise<OfficialAccountsResult | null>;

  openExternalUrl: (url: string) => Promise<void>;
  showMessage: (title: string, message: string, status?: Status) => Promise<void>;
  saveSettingsValue: (settings: BackendSettings, silent?: boolean) => Promise<unknown>;
};

export function LocalOfficialAccountsScreen({ result, actions, form, onFormChange, onBack }: {
  result: OfficialAccountsResult | null;
  actions: OfficialAccountActions;
  form: BackendSettings;
  onFormChange: (value: BackendSettings) => void;
  onBack: () => void;
}) {
  return (
    <div className="mg-page local-official-account-library">
      <PageHeader title={t("本地官方账号库")} actions={(
        <button className="cx-secondary" onClick={onBack} type="button">{t("返回供应商池")}</button>
      )} />
      <OfficialAccountsPanel result={result} actions={actions} settings={{ ...form, officialExperience: form.officialExperience ?? defaultOfficialExperience }} onSettingsChange={async (next) => {
        onFormChange(next);
        await actions.saveSettingsValue(next, true);
      }} />
    </div>
  );
}

function OfficialAccountsPanel({ result, actions, settings, onSettingsChange }: {
  result: OfficialAccountsResult | null; actions: OfficialAccountActions; settings: BackendSettings & { officialExperience: OfficialExperienceSettings };
  onSettingsChange: (settings: BackendSettings) => void;
}) {
  const accounts = result?.accounts ?? [];
  const schedule = settings.officialExperience;
  const scheduleOrder = schedule.accountScheduleOrder.length ? schedule.accountScheduleOrder
    : [...accounts].sort((a, b) => b.sort - a.sort).map(account => account.id).slice(0, 2);
  const updateSchedule = (patch: Partial<OfficialExperienceSettings>) => onSettingsChange({ ...settings,
    officialExperience: { ...schedule, accountScheduleOrder: scheduleOrder, ...patch } });
  const [loginSession, setLoginSession] = useState<OfficialLoginSessionResult | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", group: "", tags: "", sort: "0" });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [passwordOperation, setPasswordOperation] = useState<"import" | "export" | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loginSession || loginSession.status !== "pending") return;
    let disposed = false;
    const timer = window.setInterval(() => {
      void actions.officialAccountLoginStatus(loginSession.loginId).then((next) => {
        if (disposed || !next) return;
        setLoginSession(next);
        if (next.status === "success") {
          void actions.refreshOfficialAccounts(true);
          void actions.refreshOfficialModelCatalog(true, true);
          void actions.showMessage(
            t("官方账号登录"),
            tf("账号“{0}”已保存。", [next.account?.name || next.account?.email || "OpenAI"]),
            "ok",
          );
        }
      });
    }, 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [loginSession?.loginId, loginSession?.status]);

  useEffect(() => {
    setSelectedIds((current) => {
      const known = new Set(accounts.map((account) => account.id));
      return new Set(Array.from(current).filter((id) => known.has(id)));
    });
  }, [accounts.map((account) => account.id).join("|")]);

  const startLogin = async (method: "browser" | "device", accountId = "") => {
    setBusy(true);
    try {
      const session = await actions.startOfficialAccountLogin(method, accountId);
      if (!session || !isSuccessStatus(session.status)) return;
      setLoginSession(session);
      if (method === "device" && session.verificationUrl) {
        await actions.openExternalUrl(session.verificationUrl);
      }
    } finally {
      setBusy(false);
    }
  };

  const beginEdit = (account: OfficialAccount) => {
    setEditingId(account.id);
    setDraft({
      name: account.name,
      group: account.group,
      tags: account.tags.join(", "),
      sort: String(account.sort),
    });
  };

  const saveEdit = async (accountId: string) => {
    setBusy(true);
    try {
      const saved = await actions.updateOfficialAccount(accountId, {
        name: draft.name.trim(),
        group: draft.group.trim(),
        tags: draft.tags.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean),
        sort: Number.parseInt(draft.sort, 10) || 0,
      });
      if (saved && isSuccessStatus(saved.status)) setEditingId(null);
    } finally {
      setBusy(false);
    }
  };

  const submitPasswordOperation = async () => {
    if (passwordOperation === "export" && password.length < 8) {
      await actions.showMessage(t("导出官方账号"), t("导出密码至少需要 8 个字符。"), "failed");
      return;
    }
    setBusy(true);
    try {
      const operation = passwordOperation;
      const ids = selectedIds.size ? Array.from(selectedIds) : accounts.map((account) => account.id);
      const completed = operation === "import"
        ? await actions.importOfficialAccounts(password)
        : await actions.exportOfficialAccounts(ids, password);
      if (completed) {
        setPasswordOperation(null);
        setPassword("");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("官方账号库")}</CardTitle>
        <CardDescription>{result
          ? tf("{0} 个账号；登录信息由本机当前用户加密保护", [accounts.length])
          : t("正在读取官方账号")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="official-account-toolbar">
          <Toolbar>
            <Button disabled={busy} onClick={() => void startLogin("browser")}>
              <LogIn className="h-4 w-4" />
              {t("浏览器登录")}
            </Button>
            <Button disabled={busy} onClick={() => void startLogin("device")} variant="secondary">
              <KeyRound className="h-4 w-4" />
              {t("设备码登录")}
            </Button>
            <Button disabled={busy} onClick={() => setPasswordOperation("import")} variant="secondary">
              <Upload className="h-4 w-4" />
              {t("导入")}
            </Button>
            <Button disabled={busy || accounts.length === 0} onClick={() => setPasswordOperation("export")} variant="secondary">
              <Download className="h-4 w-4" />
              {t("导出")}
            </Button>
          </Toolbar>
          <Button onClick={() => void actions.refreshOfficialAccounts()} size="icon" title={t("刷新账号列表")} variant="outline">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>

        <div className="official-account-schedule">
          <label><input type="checkbox" checked={schedule.accountScheduleEnabled} disabled={accounts.length < 2}
            onChange={event => updateSchedule({ accountScheduleEnabled: event.currentTarget.checked, enabled: event.currentTarget.checked || schedule.enabled })} />
            {t("官方账号顺序调度")}</label>
          <p>{t("在 Codex 模型列表选择“官方顺序调度”来源后生效。优先使用支持所选模型的首选账号，额度用尽后切换支持该模型的备用账号；额度重置后恢复首选。固定账号聊天不参与调度。")}</p>
          <small>{t("官方账号模型目录每 15 分钟自动刷新；手动刷新覆盖所有启用账号，顺序调度显示各账号可用模型的合集。")}</small>
          <p>{t("启动登录账号与推理调度独立：Codex 前端继续使用当前登录账号，首选账号只决定调度请求的来源，不会替换启动登录。")}</p>
          <small>{t("账号行中的“切换”用于更改启动登录账号；下面的首选和备用仅用于推理调度。")}</small>
          <small>{t("切换来源沿用当前对话，不创建副本。请在回合结束后切换；错误状态需重启 Codex 后打开原对话。后续额度换号由代理完成，不改变启动登录。")}</small>
          <p>{t("当前对话切换账号后，全部新旧子代理的后续请求统一使用新账号或所选调度来源。其他独立对话保留各自选择的来源。")}</p>
          <small>{t("首次升级需重启 Codex 加载统一账号通道，之后切换无需重启。已发出的请求不重放；无法确认父子关系或目标账号不支持模型时停止请求。")}</small>
          <div className="official-account-schedule-order">
            {[0, 1].map(index => <Field key={index} label={index === 0 ? t("首选账号") : t("备用账号")}>
              <AppSelect value={scheduleOrder[index] || ""} onChange={value => {
                const next = [...scheduleOrder]; next[index] = value;
                updateSchedule({ accountScheduleOrder: next });
              }} options={[{ value: "", label: t("请选择账号") }, ...accounts.map(account => ({
                value: account.id, label: maskAccountName(account.name || account.email || account.id),
                disabled: !account.enabled || account.status !== "ready" || scheduleOrder[1 - index] === account.id,
              }))]} />
            </Field>)}
          </div>
          {schedule.accountScheduleEnabled && new Set(scheduleOrder.filter(Boolean)).size < 2
            ? <p role="alert">{t("请选择两个不同的可用账号。")}</p> : null}
          <small>{t("未返回的限额窗口表示未知。普通限速、网络和认证错误不会触发换号。流已输出后使用原生空回合继续；无法自动继续时可点击“继续任务”。当前对话的新旧子代理后续请求跟随所选调度来源；已发送的请求不会重放。")}</small>
        </div>

        {loginSession ? (
          <div className={`official-login-session ${loginSession.status}`}>
            <div>
              <strong>{loginSession.method === "device" ? t("设备码登录") : t("浏览器登录")}</strong>
              <span>{officialLoginStatusText(loginSession)}</span>
            </div>
            {loginSession.userCode ? (
              <button
                className="official-device-code"
                onClick={() => void navigator.clipboard.writeText(loginSession.userCode)}
                title={t("复制设备码")}
                type="button"
              >
                {loginSession.userCode}
                <Copy className="h-4 w-4" />
              </button>
            ) : null}
            {loginSession.status === "pending" ? (
              <Button onClick={() => {
                void actions.cancelOfficialAccountLogin(loginSession.loginId);
                setLoginSession(null);
              }} variant="ghost">
                {t("取消")}
              </Button>
            ) : (
              <Button onClick={() => setLoginSession(null)} variant="ghost">{t("关闭")}</Button>
            )}
          </div>
        ) : null}

        {accounts.length ? (
          <div className="official-account-list">
            {accounts.map((account) => {
              const active = account.id === result?.activeAccountId;
              const editing = editingId === account.id;
              return (
                <div className={`official-account-row ${active ? "active" : ""} ${account.enabled ? "" : "disabled"}`} key={account.id}>
                  <label className="official-account-select" title={t("选择用于导出")}>
                    <input
                      checked={selectedIds.has(account.id)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelectedIds((current) => {
                          const next = new Set(current);
                          if (checked) next.add(account.id);
                          else next.delete(account.id);
                          return next;
                        });
                      }}
                      type="checkbox"
                    />
                  </label>
                  <div className="official-account-main">
                    <div className="official-account-title">
                      <strong>{maskAccountName(account.name || account.email || t("未命名账号"))}</strong>
                      {active ? <span className="official-account-active">{t("启动登录账号")}</span> : null}
                      {account.planType ? <span>{account.planType}</span> : null}
                      {account.group ? <span>{account.group}</span> : null}
                    </div>
                    <div className="official-account-email">{maskAccountName(account.email || account.chatgptAccountId || account.id)}</div>
                    <div className="official-account-meta">
                      {account.tags.map((tag) => <span key={tag}>{tag}</span>)}
                      <span>{account.lastRefreshAt ? tf("刷新于 {0}", [formatUnixTime(account.lastRefreshAt)]) : t("尚未刷新")}</span>
                    </div>
                    <div className="official-account-usage">
                      <small>{officialUsageStatus(account.usage)}{account.usage?.fetchedAt ? ` · ${formatUnixTime(account.usage.fetchedAt)}` : ""}</small>
                      {officialUsageRows(account.usage).map((row, index) => <div className="official-usage-window" key={`${row.label}-${index}`}>
                        <div><strong>{row.label}</strong><span>{row.remaining == null ? t("用量未知") : `剩余 ${row.remaining}% · 已用 ${Math.round(row.used || 0)}%`}</span></div>
                        {row.remaining != null ? <progress aria-label={`${row.label}剩余额度`} max={100} value={row.remaining} /> : null}
                        <small>{row.resetsAt ? `${t("重置时间")}：${formatUnixTime(row.resetsAt)}` : t("未返回重置时间")}</small>
                      </div>)}
                      {officialCreditText(account.usage?.credits) ? <small>{officialCreditText(account.usage?.credits)}</small> : null}
                    </div>
                    {editing ? (
                      <div className="official-account-edit-grid">
                        <Field label={t("名称")}><Input value={draft.name} onChange={(event) => { const value = event.currentTarget.value; setDraft((current) => ({ ...current, name: value })); }} /></Field>
                        <Field label={t("分组")}><Input value={draft.group} onChange={(event) => { const value = event.currentTarget.value; setDraft((current) => ({ ...current, group: value })); }} /></Field>
                        <Field label={t("标签")}><Input value={draft.tags} onChange={(event) => { const value = event.currentTarget.value; setDraft((current) => ({ ...current, tags: value })); }} /></Field>
                        <Field label={t("排序")}><Input inputMode="numeric" value={draft.sort} onChange={(event) => { const value = event.currentTarget.value; setDraft((current) => ({ ...current, sort: value })); }} /></Field>
                      </div>
                    ) : null}
                  </div>
                  <div className="official-account-actions">
                    {editing ? (
                      <>
                        <Button disabled={busy} onClick={() => void saveEdit(account.id)} size="icon" title={t("保存")}><Save className="h-4 w-4" /></Button>
                        <Button onClick={() => setEditingId(null)} size="icon" title={t("取消")} variant="ghost"><RotateCcw className="h-4 w-4" /></Button>
                      </>
                    ) : (
                      <>
                        <Button disabled={busy || !account.enabled} onClick={() => void actions.switchOfficialAccount(account.id)}>{t(active ? "恢复登录" : "切换")}</Button>
                        <Button disabled={busy} onClick={() => void actions.refreshOfficialAccount(account.id)} size="icon" title={t("刷新令牌与用量")} variant="outline"><RefreshCw className="h-4 w-4" /></Button>
                        <Button disabled={busy} onClick={() => void startLogin("browser", account.id)} size="icon" title={t("重新登录")} variant="outline"><KeyRound className="h-4 w-4" /></Button>
                        <Button onClick={() => beginEdit(account)} size="icon" title={t("编辑")} variant="outline"><Edit3 className="h-4 w-4" /></Button>
                        <Button disabled={active} onClick={() => void actions.updateOfficialAccount(account.id, { enabled: !account.enabled })} size="icon" title={account.enabled ? t("禁用") : t("启用")} variant="outline">
                          {account.enabled ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
                        </Button>
                        <Button disabled={active} onClick={() => void actions.deleteOfficialAccount(account)} size="icon" title={t("删除")} variant="ghost"><Trash2 className="h-4 w-4" /></Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="official-account-empty">
            <UserRound className="h-6 w-6" />
            <strong>{t("尚未保存官方账号")}</strong>
            <span>{t("使用浏览器登录、设备码登录，或导入现有 auth.json。")}</span>
          </div>
        )}
      </CardContent>
      {passwordOperation ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card official-account-password-modal">
            <div className="modal-head">
              <div>
                <h2>{passwordOperation === "import" ? t("导入官方账号") : t("导出加密备份")}</h2>
                <p>{passwordOperation === "import"
                  ? t("导入普通 auth.json 时密码可以留空；导入加密备份时请输入备份密码。")
                  : t("备份使用 Argon2id 和 AES-256-GCM 加密，密码至少 8 个字符。")}</p>
              </div>
              <button className="toast-close" onClick={() => {
                setPasswordOperation(null);
                setPassword("");
              }} type="button">×</button>
            </div>
            <Field label={t("备份密码")}>
              <Input autoFocus onChange={(event) => setPassword(event.currentTarget.value)} type="password" value={password} />
            </Field>
            <Toolbar>
              <Button disabled={busy} onClick={() => void submitPasswordOperation()}>
                {passwordOperation === "import" ? <Upload className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                {passwordOperation === "import" ? t("选择文件并导入") : t("选择位置并导出")}
              </Button>
              <Button onClick={() => {
                setPasswordOperation(null);
                setPassword("");
              }} variant="secondary">{t("取消")}</Button>
            </Toolbar>
          </div>
        </div>
      ) : null}

    </Card>
  );
}

function officialLoginStatusText(session: OfficialLoginSessionResult) {
  if (session.status === "pending") return session.method === "device" ? t("请在打开的页面输入设备码") : t("请在登录窗口完成 OpenAI 登录");
  if (session.status === "success") return t("登录成功，账号已安全保存");
  if (session.status === "cancelled") return t("登录已取消");
  return session.error || t("登录失败，请重试");
}

function formatUnixTime(timestamp: number) {
  return new Date(timestamp * 1000).toLocaleString();
}
