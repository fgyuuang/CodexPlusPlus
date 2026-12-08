# 2026-11-24 本地改动召回与验收范围

- 工作分支：`codex/development-mainline-v2.8.0`；差异基线：`dc97f6044`。这里记录整个冻结输入中可见的本地功能，不把先前其他改动归为本轮新增。
- 首次发布 `20261124-154137-b6ff9495` 在 `rust-check` 退出 101，原因是网关诊断测试样例缺少 `RouteStep.attempt_ms`。修正后测试目标通过类型检查。按用户最新要求只执行验证、整理草稿，未重新启动发布，未打包、交付或替换安装文件，也未提交或推送。
- 投稿材料：[PR 草稿](2026-11-24-pr-drafts.md)、[Issue 草稿与上游核对](2026-11-24-issue-drafts.md)。同工作区的其他差异见下文，不捆绑进网关观测 PR。
- [五项独立修复的复核、补丁与 PR/Issue 草稿](2026-11-24-independent-pr-recall.md)。重置券已与上游 #3196 去重；其他功能保持各自的验证和投稿边界。

## 本轮网关观测改动

| 范围 | 行为 | 主要位置 |
| --- | --- | --- |
| 供应商积分与费用 | 区分供应商上报的实际积分、当前模型单价和估算费用；按已确认的上游模型归类 WorkBuddy 区域积分；无缓存、价格或账单档位证据时不编数字。统计不把「当前登录账号」作为业务供应商展示。 | `gateway/usage.rs`、`request_log.rs`、`App.tsx`、`GatewayUsage.tsx`、`gateway-model.ts` |
| 用量图表 | 「今天」按小时，其余按日期；历史只保留已有聚合，不给旧日数据补造小时点。每日用量与用量分布横向切换，支持柱/折线、热力图及 Agent → 供应商 → 模型的流向。积分与 token 分开选度量。 | `GatewayUsage.tsx`、`UsageVisuals.tsx`、`usage-visuals-model.ts`、`gateway/usage.rs` |
| 订阅额度 | 记录可观测的额度历史；账号卡片内看总览、各额度窗口的趋势及对应日历。标明重置边界、短周期起止、推定满额起点和预测；区分实测与推测，不硬编码所有账号都有 5 小时和每周额度。 | `ProviderQuotaPanel.tsx`、`QuotaCalendar.tsx`、`quota-timeline.ts`、`gateway/quota_history.rs`、`gateway/quota.rs` |
| 路由与会话 | 支持按会话/请求浏览、时间和状态过滤、锁定请求、尝试路径和阶段耗时、模型与供应商归属。上下文窗口显示缓存命中、已用和剩余、角色分类和轮次，还可点击趋势上的请求。地图保留可读色块，方格按整格分配；趋势曲线填色，对跨无读数的连接用虚线。 | `RoutingObservatory.tsx`、`RequestRouteDetails.tsx`、`RoutingContext.tsx`、`RoutingSnapshot.tsx`、`routing-session-model.ts`、`request-route-timing.ts`、`context-map-model.ts` |
| 原文片段 | 默认不采集。仅管理器主动开启后，暂存指定 Agent 会话中新请求里的用户/助手文本；每条最多 8 段，每段最多 320 字符，最多 10 条请求、10 分钟。不写请求日志，不补录历史，不从响应流另存正文，支持立即清除。浏览器预览仅用示例文本。 | `ContextSnippets.tsx`、`request_context_preview.rs`、`request_log_context.rs`、`launcher.rs`、Manager Tauri 命令 |
| Work 模式 | 共享网关模型选择能力，Work 入口可以看到网关模型而非只有当前登录账号的原生列表；保留会话和连接来源约束。 | `72-work-gateway.js`、`70-model-catalog.js`、`30-service-tier.js`、`work-gateway.test.ts` |

单请求额度扣减目前没有足够证据做准确归因，不在路由详情展示长期「未检测到」的指标。供应商额度以观测快照、窗口走势和预测为主。

## 同一工作区已有的其他差异

- 重置卡操作：结果不明时按同一请求标识核实，放弃需显式确认；只处理相关账号的旧额度冷却。见 `gateway/reset_credits.rs`、`gateway/key_pool.rs`、`GatewayProviders.tsx`、`reset-card-operation.ts`。
- 会话恢复与连接：托管会话恢复及明确失败时的旧 provider 兼容，保留来源；`connect/app_server.rs` 区分可重试中间错误与终止错误。
- 任务板：读取 Codex 原生本地项目显示名，归一 Windows 路径，保持任务板项目识别。微信面板另有失败消息入口、等待状态和重试操作提示。
- Windows 停止：仅忽略已核实退出进程的 TCP 监听残留，不把其他进程误判成端口已释放。配套 bridge、CDP、任务板及前端测试随代码一起更新。
- 验收材料：`apps/codex-plus-manager/preview/` 提供 Vite 示例数据和交互；`.playwright-cli/` 是本地截图与快照，`site/design-lab/` 是设计实验，均不作为发布或提交证据。旧的开发发布计划是工作区已有资料，本轮不纳入交付。

真实供应商价格与积分、Work 模式真实发起请求、重置卡实际扣减以及桌面端原文暂存仍以用户运行新版后的场景验收为准；示例数据和自动测试不代替这些操作。

## 2026-11-24 首轮测试记录（未发布）

| 检查范围 | 结果 |
| --- | --- |
| TypeScript `tsc --noEmit`、`cargo fmt --all -- --check`、`git diff --check` | 通过。 |
| Manager 定向前端 | 116 通过，含用量与计价、额度、路由耗时和上下文、Work 网关模型、重置卡流程。 |
| Manager `src/*.test.ts` | 2502 通过、2 跳过、1 失败。单独运行 `provider-page.test.ts` 可复现。 |
| 注入端 `assets/inject/*.test.cjs` | 106 通过、4 失败。4 项均在 `retired-features.test.cjs`；从 `dc97f6044` 读取测试及其输入，在内存中逐项复跑，失败项相同。 |
| Rust `cargo check -p codex-plus-core --test all --quiet` | 通过；此前缺少 `RouteStep.attempt_ms` 的测试结构体已修复。 |
| Rust 集成 `bridge_routes::`、`cdp_bridge::`、`task_board::` | 258 通过，串行运行。 |
| Rust 定向单元 | 复用已有 debug 测试程序，41 通过，覆盖 `gateway::usage`、`gateway::quota_history`、`gateway::reset_credits`、`request_log` 和 `request_context_preview`。 |
| Rust `gateway_diagnostics::` | 16 通过、1 失败；失败项单独串行复跑仍失败，退出 101。 |
| 注入生成物 | `assemble-renderer-inject.mjs --check` 通过；`assemble-provider-editing.mjs --check` 失败。前者只验证总包与当前分片一致。 |

首轮记录的三个待查项（处理结果见下一节）：

1. `42-provider-editing.generated.js` 缺少 `gateway-model.ts` 新导出的 `usageProviderLabel`。仅在内存生成做了对照，未改写产物。后续先运行 `node scripts/assemble-provider-editing.mjs`，再运行 `node scripts/assemble-renderer-inject.mjs`，重跑两个 `--check` 和 `provider-page.test.ts`。
2. `gateway_diagnostics::every_generic_agent_is_verified_read_only_after_connecting` 对 OMP 的临时 `models.yml` 返回 `configChanged`（`managed_config_changed`），预期 `awaitingTraffic`。未在干净 Rust 基线上复现，不能判定是旧问题或本轮回归；也不能把测试结果当作真实 OMP 环境已复现。
3. 注入端 4 项失败属于本地分支基线已存在的契约冲突：Zed / worktree 入口、旧后端开关、菜单汉化和快启动。是否保留对应旧功能，以及如何让其和上游契约兼容，应独立决定；不能记为本轮新增回归，亦不能把整套测试报绿。

未运行全量 Rust workspace 测试、生产 Vite 构建或 Release，没有生成桌面程序用于本轮实机验收。

## 交接复核与修复（未发布）

1. **供应商编辑分片已同步。** 先重建 `42-provider-editing.generated.js`，再重建总注入包。两条组装脚本的 `--check` 均通过；运行中的客户端未被替换。
2. **OMP 假阳性已修。** 原有二进制在当前环境能重现，隔离拓展目录后同一用例通过。接入写目录时包含拓展供应商，诊断却使用持久化目录，导致 OMP 的 YAML 投影漏掉拓展模型。管理器已复用其运行时目录传给诊断。新回归用临时 Agent 配置对比两份目录，并验证真的更改端点仍会报警、诊断不写文件。18 项网关诊断测试通过。
3. **旧注入测试已对齐本地契约。** fork 保留 Zed / worktree、限定范围的菜单汉化和显式开启的快速启动；更新测试保护后端开关、全局停用、菜单范围及普通网络请求不受快速启动影响。保留会话分享退役和发布类名兼容断言，未删除现有功能或改动它们的运行代码。112 项注入端测试通过；这部分是 fork 专用测试，不随上游功能 PR 提交。

最终复跑：Manager 全量前端 2503 通过、2 跳过；TypeScript、Manager Rust `cargo check -p codex-plus-manager --lib`、`cargo fmt --all -- --check`、`git diff --check` 均通过。网关诊断、桥接、CDP 与任务板合计 276 项 Rust 集成测试串行通过，其中包含上述 18 项诊断测试；未运行全量 Rust workspace 测试。

真实 OMP 客户端、真实供应商调用和新桌面端未验收；本轮没有启动 Release、替换安装、提交或推送。
