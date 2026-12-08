const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const source = readFileSync(`${__dirname}/renderer-inject.js`, "utf8");

// The fork retains the documented Zed/worktree adapters. Session sharing stays retired.
test("fork project adapters preserve their local bridge entry points and class names", () => {
  assert.match(source, /postJson\("\/zed-remote\/open"/);
  assert.match(source, /postJson\("\/upstream-worktree\/create"/);
  assert.match(source, /zedRemoteButtonClass = "codex-zed-remote-button"/);
  assert.match(source, /upstreamWorktreeDialogClass = "codex-upstream-worktree-dialog"/);
  assert.match(source, /function installCodexRemoteSessionRecoveryListener\(/);
});

test("session sharing stays retired independently of local project adapters", () => {
  assert.match(source, /sessionShareButtonClass = "codex-session-share-button"/);
  assert.doesNotMatch(source, /function (?:installSessionShareButton|createSessionShare|installSessionShareImportListener)\(/);
  assert.doesNotMatch(source, /(?:postJson|bridgeCall)\("\/(?:share\/create|session\/export)"/);
});

test("project switches follow backend settings without reviving retired settings", () => {
  const style = readFileSync(`${__dirname}/renderer-inject/10-style.js`, "utf8");
  const begin = style.indexOf("  function defaultCodexPlusSettings()");
  const end = style.indexOf("  // Dream skin runtime", begin);
  assert.ok(begin >= 0 && end > begin);
  const context = vm.createContext({
    window: {}, localStorage: { getItem: () => "{}" },
    conversationViewDefaultWidth: 900, codexPlusSettingsKey: "fixture",
    codexPlusBackendSettings: {
      enhancementsEnabled: true,
      codexAppZedRemoteOpen: true, codexAppUpstreamWorktreeCreate: true,
      codexAppNativeMenuTranslation: true, codexAppSessionShare: true,
      codexAppNativeMenuPlacement: false, codexAppStepwiseEnabled: true,
    },
  });
  vm.runInContext(`${style.slice(begin, end)}\nglobalThis.readSettings = codexPlusSettings;`, context);
  const active = context.readSettings();
  assert.equal(active.zedRemoteOpen, true);
  assert.equal(active.upstreamWorktreeCreate, true);
  assert.equal(active.nativeMenuPlacement, false);
  assert.equal(active.stepwise, true);
  context.codexPlusBackendSettings.codexAppSessionShare = false;
  context.codexPlusBackendSettings.codexAppNativeMenuTranslation = false;
  assert.deepEqual(context.readSettings(), active, "retired backend flags do not change active settings");
  context.codexPlusBackendSettings.codexAppZedRemoteOpen = false;
  assert.equal(context.readSettings().zedRemoteOpen, false);
  assert.equal(context.readSettings().upstreamWorktreeCreate, true);
  context.codexPlusBackendSettings.enhancementsEnabled = false;
  assert.equal(context.readSettings().zedRemoteOpen, false);
  assert.equal(context.readSettings().upstreamWorktreeCreate, false);
});

function installForceChinese(fixture) {
  const prelude = readFileSync(`${__dirname}/renderer-inject/00-prelude.js`, "utf8");
  const begin = prelude.indexOf("  function installCodexPlusForceChineseLocale()");
  const end = prelude.indexOf("  const helperBase =", begin);
  assert.ok(begin >= 0 && end > begin);
  // 读写 localeOverride 用的是 20-menu.js 里真实的宿主服务 / state API 双通道。
  const menu = readFileSync(`${__dirname}/renderer-inject/20-menu.js`, "utf8");
  const menuBegin = menu.indexOf("  function codexHostServicesFromModule(");
  const menuEnd = menu.indexOf("  function codexAmbientSuggestionsDescription(", menuBegin);
  assert.ok(menuBegin >= 0 && menuEnd > menuBegin);
  vm.runInContext(
    `${menu.slice(menuBegin, menuEnd)}\n${prelude.slice(begin, end)}\nglobalThis.install = installCodexPlusForceChineseLocale;`,
    fixture.context,
  );
  fixture.context.install();
  return fixture;
}

test("renderer startup forces zh-CN through the native locale setting", async () => {
  const fixture = installForceChinese(forceChineseContext({ enabled: true }));
  const { context, calls } = fixture;
  assert.equal(context.navigator.language, "zh-CN");
  // languages 是沙箱 realm 里造的数组，摊平到本 realm 再比，否则 deepStrictEqual 会
  // 因为 Array.prototype 不同而判「结构相同但非同一引用」。
  assert.deepEqual([...context.navigator.languages], ["zh-CN", "zh", "en-US", "en"]);
  await fixture.settled();
  assert.equal(context.window.localStorage.getItem(fixture.managedKey),
    JSON.stringify({ appliedLocale: "zh-CN", previousValue: "en-US" }),
    "the native value it overwrites is remembered so it can be restored");
  assert.deepEqual(calls.map(call => [call.method, call.params.key, call.params.value]), [
    ["get-setting", "localeOverride", undefined],
    ["set-setting", "localeOverride", "zh-CN"],
  ]);
});

test("fork menu localization stays scoped away from conversation and extension UI", () => {
  const menus = readFileSync(`${__dirname}/renderer-inject/80-session-share.js`, "utf8");
  const begin = menus.indexOf("  function localizeCodexMenuAttributes(");
  const end = menus.indexOf("  async function loadUpstreamBranchDefaults(", begin);
  assert.ok(begin >= 0 && end > begin);
  const translated = new Map([["Rename", "translated"]]);
  function item(scope, excluded = false, extension = false) {
    const attrs = new Map([["aria-label", "Rename"]]);
    return {
      extension,
      attrs,
      closest: (selector) => selector === "native-menu" ? scope : excluded,
      getAttribute: (name) => attrs.get(name),
      setAttribute: (name, value) => attrs.set(name, value),
    };
  }
  const native = item(true);
  const chat = item(true, true);
  const extension = item(true, false, true);
  const outside = item(false);
  const context = vm.createContext({
    codexMenuLocalizationMap: translated,
    codexMenuLocalizationScopeSelector: () => "native-menu",
    isExtensionUiNode: (node) => node.extension,
  });
  vm.runInContext(`${menus.slice(begin, end)}\nglobalThis.localize = localizeCodexMenuAttributes;`, context);
  assert.equal(context.localize({ querySelectorAll: () => [native, chat, extension, outside] }), true);
  assert.equal(native.attrs.get("aria-label"), "translated");
  for (const skipped of [chat, extension, outside]) assert.equal(skipped.attrs.get("aria-label"), "Rename");
});

test("force Chinese locale installs once per configuration", async () => {
  const fixture = installForceChinese(forceChineseContext({ enabled: true }));
  await fixture.settled();
  const afterFirst = fixture.calls.length;
  fixture.context.install();
  await fixture.settled();
  assert.equal(fixture.calls.length, afterFirst, "re-running with the same config does not resync");
  assert.equal(fixture.context.window.__codexPlusForceChineseLocaleInstalled, "2:on:zh-CN");
});

test("force Chinese locale leaves everything alone while it is switched off", async () => {
  const fixture = installForceChinese(forceChineseContext({ enabled: false }));
  const { context } = fixture;
  assert.equal(context.navigator.language, "en-US");
  assert.deepEqual(context.navigator.languages, ["en-US"]);
  await fixture.settled();
  assert.deepEqual(fixture.calls, [], "no native read or write without a managed marker");
  assert.deepEqual(fixture.writes, []);
});

test("force Chinese locale retries while the Codex state API is still unavailable", async () => {
  // 注入早于 App asset 就绪时，state API 的头几次调用必然失败；重试要把它救回来，
  // 否则第一次失败会被永久缓存的 promise 记住，语言包再也打不上。
  const fixture = installForceChinese(forceChineseContext({ enabled: true, failFirst: 3 }));
  await fixture.settled();
  await fixture.settled();
  const methods = fixture.calls.map(call => call.method);
  assert.deepEqual(methods, ["get-setting", "get-setting", "get-setting", "get-setting", "set-setting"],
    "three failed reads are retried before the write lands");
  assert.equal(fixture.current(), "zh-CN");
  assert.deepEqual(fixture.reloads, ["reload"]);
});

test("force Chinese locale writes through Codex host services when the state API is gone (#2755)", async () => {
  // Codex 26.10+ 已没有 get-setting / set-setting，设置只能经宿主服务 settings.write 写入；
  // 只走 state API 时 localeOverride 永远写不进去，也不会刷新，界面一直是英文。
  const hostSettings = {};
  const fixture = installForceChinese(forceChineseContext({ enabled: true, hostSettings }));
  await fixture.settled();
  await fixture.settled();
  assert.deepEqual(fixture.calls, [], "the retired state API is not needed");
  assert.deepEqual(fixture.hostCalls, [["readAll"], ["write", "localeOverride", "zh-CN"]]);
  assert.equal(hostSettings.localeOverride, "zh-CN");
  assert.equal(fixture.local.get(fixture.managedKey),
    JSON.stringify({ appliedLocale: "zh-CN", previousValue: null }),
    "an unset localeOverride is remembered as null so switching off clears it again");
  assert.deepEqual(fixture.reloads, ["reload"], "the page reloads once so the locale takes effect");

  // 已经是 zh-CN 时不再写入、不再刷新。
  const again = installForceChinese(forceChineseContext({ enabled: true, hostSettings }));
  await again.settled();
  await again.settled();
  assert.deepEqual(again.hostCalls, [["readAll"]]);
  assert.deepEqual(again.reloads, []);
});

test("switching force Chinese off restores the previous locale through host services", async () => {
  const hostSettings = { localeOverride: "zh-CN" };
  const fixture = installForceChinese(forceChineseContext({
    enabled: false,
    hostSettings,
    managed: { appliedLocale: "zh-CN", previousValue: "ja-JP" },
  }));
  await fixture.settled();
  await fixture.settled();
  assert.deepEqual(fixture.hostCalls, [["readAll"], ["write", "localeOverride", "ja-JP"]]);
  assert.equal(hostSettings.localeOverride, "ja-JP");
  assert.equal(fixture.local.has(fixture.managedKey), false);
  assert.deepEqual(fixture.reloads, ["reload"]);
});

test("force Chinese locale handles legacy managed record and late Statsig patch reload (#3514 / #3523)", async () => {
  // 1. 旧版 managed 记录使用 `applied` 键名，关闭强制中文时仍能正确恢复原语言并清理晚重载标记。
  const legacyHost = { localeOverride: "zh-CN" };
  const legacyFixture = installForceChinese(forceChineseContext({
    enabled: false,
    hostSettings: legacyHost,
    managed: { applied: "zh-CN", previousValue: "en-US" },
    sessionSeed: [["codexPlus.forceChineseLocale.latePatchReload.v1", JSON.stringify("zh-CN")]],
  }));
  await legacyFixture.settled();
  await legacyFixture.settled();
  assert.equal(legacyHost.localeOverride, "en-US");
  assert.equal(legacyFixture.local.has(legacyFixture.managedKey), false);
  assert.equal(legacyFixture.session.has("codexPlus.forceChineseLocale.latePatchReload.v1"), false);
  assert.deepEqual(legacyFixture.reloads, ["reload"]);

  // 2. Statsig 已在补丁前初始化且 enable_i18n 为 false，但 localeOverride 已是 zh-CN：受控重载一次。
  const lateHost = { localeOverride: "zh-CN" };
  const lateClient = {
    getLayer: (name) => ({
      __value: { enable_i18n: false },
      get: (key, fallback) => (name === "72216192" && key === "enable_i18n" ? false : fallback),
    }),
    getDynamicConfig: () => ({ value: {}, get: (_k, fb) => fb }),
  };
  const lateFixture = installForceChinese(forceChineseContext({
    enabled: true,
    hostSettings: lateHost,
    statsig: { firstInstance: lateClient },
  }));
  await lateFixture.settled();
  await lateFixture.settled();
  assert.deepEqual(lateFixture.reloads, ["reload"]);
  assert.equal(
    lateFixture.session.get("codexPlus.forceChineseLocale.latePatchReload.v1"),
    JSON.stringify("zh-CN"),
  );

  // 同会话带着晚重载标记再次遇到未生效状态时，不再循环重载。
  const guardedFixture = installForceChinese(forceChineseContext({
    enabled: true,
    hostSettings: lateHost,
    statsig: {
      firstInstance: {
        getLayer: () => ({ __value: { enable_i18n: false }, get: (_k, fb) => fb }),
        getDynamicConfig: () => ({ value: {}, get: (_k, fb) => fb }),
      },
    },
    sessionSeed: [["codexPlus.forceChineseLocale.latePatchReload.v1", JSON.stringify("zh-CN")]],
  }));
  await guardedFixture.settled();
  await guardedFixture.settled();
  assert.deepEqual(guardedFixture.reloads, []);

  // 3. 若补丁安装前 enable_i18n 已为 true 且页面已正常渲染中文（非英文首帧），不触发重载并清理晚重载标记。
  const alreadyOnFixture = installForceChinese(forceChineseContext({
    enabled: true,
    hostSettings: { localeOverride: "zh-CN" },
    bodyText: "跳转到内容 新聊天 项目 最近 我们要构建什么？",
    statsig: {
      firstInstance: {
        getLayer: () => ({ __value: { enable_i18n: true }, get: (k, fb) => (k === "enable_i18n" ? true : fb) }),
        getDynamicConfig: () => ({ value: {}, get: (_k, fb) => fb }),
      },
    },
    sessionSeed: [["codexPlus.forceChineseLocale.latePatchReload.v1", JSON.stringify("zh-CN")]],
  }));
  await alreadyOnFixture.settled();
  await alreadyOnFixture.settled();
  assert.deepEqual(alreadyOnFixture.reloads, []);
  assert.equal(alreadyOnFixture.session.has("codexPlus.forceChineseLocale.latePatchReload.v1"), false);

  // 4. 若 Statsig 在首帧后自行把 enable_i18n 翻成 true，但页面仍卡在英文首帧，同样受控重载一次。
  const stuckEnglishFixture = installForceChinese(forceChineseContext({
    enabled: true,
    hostSettings: { localeOverride: "zh-CN" },
    bodyText: "Skip to content New chat Projects Recents What should we build?",
    statsig: {
      firstInstance: {
        getLayer: () => ({ __value: { enable_i18n: true }, get: (k, fb) => (k === "enable_i18n" ? true : fb) }),
        getDynamicConfig: () => ({ value: {}, get: (_k, fb) => fb }),
      },
    },
  }));
  await stuckEnglishFixture.settled();
  await stuckEnglishFixture.settled();
  assert.deepEqual(stuckEnglishFixture.reloads, ["reload"]);
  assert.equal(
    stuckEnglishFixture.session.get("codexPlus.forceChineseLocale.latePatchReload.v1"),
    JSON.stringify("zh-CN"),
  );
});

test("avatar overlay layout survives document_start when documentElement is null (#3514 / #3523)", () => {
  const shard = readFileSync(`${__dirname}/renderer-inject/98-avatar-overlay-layout.js`, "utf8");
  const listeners = [];
  const attrs = new Map();
  const appended = [];
  const doc = {
    documentElement: null,
    head: null,
    getElementById: () => null,
    createElement: () => ({ id: "", dataset: {}, textContent: "" }),
    addEventListener: (name, fn) => listeners.push([name, fn]),
  };
  const ctx = vm.createContext({
    document: doc,
    globalThis: {},
    codexPlusSettings: () => ({ activityOverlayRight: true }),
  });
  // Page.addScriptToEvaluateOnNewDocument 触发时 documentElement / head 均为 null，不能抛 TypeError 中断后续启动项。
  assert.doesNotThrow(() => vm.runInContext(shard, ctx));
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0][0], "DOMContentLoaded");

  doc.documentElement = {
    toggleAttribute: (k, v) => attrs.set(`toggle:${k}`, v),
    setAttribute: (k, v) => attrs.set(k, v),
    appendChild: (node) => appended.push(node),
  };
  doc.head = { appendChild: (node) => appended.push(node) };
  listeners[0][1]();
  assert.equal(attrs.get("data-codex-plus-activity-overlay-right"), "true");
  assert.equal(appended.length, 1);
});

test("fork fast startup requires explicit opt-in and does not time out ordinary fetches", async () => {
  const prelude = readFileSync(`${__dirname}/renderer-inject/00-prelude.js`, "utf8");
  const begin = prelude.indexOf("  function installCodexPlusFastStartup() {");
  const end = prelude.indexOf("\n  }", begin) + "\n  }".length;
  assert.ok(begin >= 0 && end > begin);
  const calls = [];
  const timers = [];
  const fetch = async (...args) => { calls.push(args); return "native response"; };
  const initializeAsync = async () => "native initialization";
  const client = {
    initializeAsync,
    loadingStatus: "Loading",
  };
  const window = {
    __CODEX_PLUS_FAST_STARTUP__: { enabled: false, statsigTimeoutMs: 100 },
    __STATSIG__: { firstInstance: client },
    location: { href: "app://-/" },
    fetch,
    setTimeout: (_, ms) => { timers.push(ms); return timers.length; },
    clearTimeout: () => {},
    setInterval: () => {},
  };
  const context = vm.createContext({ window, URL, AbortController });
  vm.runInContext(`${prelude.slice(begin, end)}\nglobalThis.install = installCodexPlusFastStartup;`, context);
  context.install();
  assert.equal(window.fetch, fetch);
  assert.equal(client.initializeAsync, initializeAsync);
  assert.equal(client.loadingStatus, "Loading");
  assert.deepEqual(timers, []);

  window.__CODEX_PLUS_FAST_STARTUP__.enabled = true;
  context.install();
  assert.notEqual(window.fetch, fetch);
  assert.equal(client.loadingStatus, "Ready");
  const patchedFetch = window.fetch;
  context.install();
  assert.equal(window.fetch, patchedFetch, "reinstall does not wrap fetch again");
  const init = { method: "POST" };
  assert.equal(await window.fetch("https://example.test", init), "native response");
  assert.equal(calls[0][1], init);
  assert.deepEqual(timers, []);
  await window.fetch("https://api.statsigcdn.com/v1/initialize", init);
  assert.equal(calls[1][1].signal instanceof AbortSignal, true);
  assert.deepEqual(timers, [100]);

  assert.match(source, /installCodexPlusFastStartup\(\);/);
  assert.match(source, /function patchStatsigModelDynamicConfig\(/);
  assert.match(source, /function patchStatsigModelWhitelist\(/);
  assert.match(source, /patchStatsigModelWhitelist\(\);/);
});

// hostSettings 模拟 Codex 26.10+：设置只能经 app-shared 导出的宿主服务读写，state API 已不存在。
function forceChineseContext({ enabled = true, managed = null, current = "en-US", failFirst = 0, hostSettings = null, statsig = null, sessionSeed = [], bodyText = "" } = {}) {
  const managedKey = "codexPlus.forceChineseLocale.managed.v1";
  const local = new Map(managed ? [[managedKey, JSON.stringify(managed)]] : []);
  const session = new Map(sessionSeed);
  const calls = [];
  const hostCalls = [];
  const writes = [];
  const reloads = [];
  const host = hostSettings && {
    applicationState: {},
    settings: {
      readAll: async () => {
        hostCalls.push(["readAll"]);
        return { values: { ...hostSettings } };
      },
      write: async (key, value) => {
        hostCalls.push(["write", key, value]);
        hostSettings[key] = value;
      },
    },
  };
  const context = vm.createContext({
    document: { body: { innerText: bodyText } },
    window: {
      __CODEX_PLUS_FORCE_CHINESE_LOCALE__: { enabled, locale: "zh-CN" },
      ...(statsig ? { __STATSIG__: statsig } : {}),
      localStorage: {
        getItem: (key) => local.get(key) ?? null,
        setItem: (key, value) => { writes.push([key, value]); local.set(key, value); },
        removeItem: (key) => { writes.push([key, null]); local.delete(key); },
      },
      sessionStorage: {
        getItem: (key) => session.get(key) ?? null,
        setItem: (key, value) => session.set(key, value),
        removeItem: (key) => session.delete(key),
      },
      location: { reload: () => reloads.push("reload") },
      setInterval: () => 0,
      clearInterval: () => {},
      // 重试退避靠 window.setTimeout：夹具里立刻回调，否则用例会一直等真实计时。
      setTimeout: (callback) => { callback(); return 0; },
      clearTimeout: () => {},
    },
    navigator: { userAgent: "test", language: "en-US", languages: ["en-US"] },
    loadCodexAppModule: async (assetPrefix) => {
      // 宿主服务对象挂在压缩后的导出名上（实际产物里是活绑定）。
      if (host && assetPrefix === "app-shared-") return { Qot: host, tst: () => {} };
      throw Error(`未找到 Codex App asset: ${assetPrefix}`);
    },
    codexStateCall: async (method, { params }) => {
      if (host) throw Error("Codex 状态 API 不可用 (app-shared-: state export unavailable)");
      calls.push({ method, params });
      // failFirst 用来模拟注入早于 asset 就绪：state API 头几次调用必然失败。
      if (calls.length <= failFirst) throw Error("Codex 状态 API 不可用 (test)");
      if (method === "get-setting") return { value: current };
      assert.equal(method, "set-setting");
      assert.equal(params.key, "localeOverride");
      current = params.value;
      return null;
    },
  });
  return {
    context, calls, hostCalls, writes, reloads, local, session, managedKey,
    current: () => current,
    // 安装函数里同步读设置是 fire-and-forget，等微任务清空后再断言。
    settled: () => new Promise((resolve) => setImmediate(resolve)),
  };
}

