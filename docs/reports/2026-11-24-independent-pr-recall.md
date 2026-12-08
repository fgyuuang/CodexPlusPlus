# 2026-11-24 独立修复召回与投稿草稿

本地分支 `codex/development-mainline-v2.8.0`，起点 `dc97f6044`；投稿比对基线为上游 `main` 的 `675295343b4ce27171085b2ffe1cac34bfeda0cf`。没有把上游合进本地工作区。以下五项与网关用量、上下文观测、Work 模型选择、预览数据均分开。未提交、推送或建线上 PR/Issue。

## 重置券：已覆盖与剩余差异

[上游 PR #3196](https://github.com/BigPizzaV3/CodexPlusPlus/pull/3196) 已合并，于北京时间 2026-11-22 02:31:51 记录合并。上游已经有本地操作记录、账号级互斥、同一操作 ID 持久化及重启后复用；`26dee318c` 又覆盖返回码及放弃操作。两份候选都没有替换上游操作 ID、界面或 journal 格式。

### PR 1：fix(gateway): 保留被拒绝核实的重置券操作

- **问题 / Issue 正文**：第一次提交消费后连接断开，无法判断是否扣卡。随后用户核实同一笔操作，服务返回 `429`。旧逻辑把本次 HTTP 拒绝当作整笔操作未扣卡，清掉 pending；再试会换 ID，可能再次扣卡。期望返回「上次结果仍未知」，并保留原 ID；明确的新消费被拒仍正常结束。
- **实现**：仅在重试既有 pending 且返回 HTTP 拒绝时保留记录；不改变 `reset`、`already_redeemed`、`no_credit` 等协议级结果，也不改变显式放弃行为。新回归使用本地模拟服务，依次断开、返回 `429`、确认已兑换，断言三次 ID 一致。
- **补丁**：[reset-credit-rejected-verification.patch](../../output/contributions-20261124/reset-credit-rejected-verification.patch)，只改 `reset_credits.rs`。干净上游可应用；本地对应模拟测试已通过，候选自身须补跑 Rust 测试。

### PR 2：fix(gateway): 兑换成功后只解除原有的账号额度冷却

- **问题 / Issue 正文**：订阅账号因耗尽额度进入网关冷却；服务端确认重置后，网关继续按重置前的冷却转走请求。期望只解除兑换前已存在的账号额度冷却，不解除之后的新冷却、账号认证冷却或 [#3229](https://github.com/BigPizzaV3/CodexPlusPlus/issues/3229) 的逐模型限流。
- **实现**：在进程内关联第一次请求、原供应商与开始时间，成功写入操作记录后按该关联清理。重试不重新取时间、不转移到其他账号别名；没有首次请求证据（如重启）就不清，首次返回「已兑换」也不把旧消费当成本次重置。未改路由优先级、观测事件及持久化格式。
- **补丁**：[reset-credit-old-cooldown.patch](../../output/contributions-20261124/reset-credit-old-cooldown.patch)，只改 `reset_credits.rs` 和 `key_pool.rs`；以原始上游基线为准单独应用。与 PR 1 都修改 `Redemption` 附近，先落一份后另一份应刷新基线并复跑测试。上游适配新增逐模型限流、较新冷却及认证失败的断言，尚未运行候选 Rust 测试。
- **只留 fork**：基于操作预览状态的确认凭据及过期确认拒绝，涉及 IPC 和 UI，当前不随这两份贡献。多窗口先在本地实机验收。

## 其他四项：分别召回

| 范围 | 已核实的行为 | 投稿状态 / 验收条件 |
| --- | --- | --- |
| 旧 provider 会话恢复 | `30-service-tier.js` 只在原生明确拒绝本地 `openai → codex_plus_managed` 恢复时按原 provider 重试一次，保留模型等选择，移除受管配置。超时、远程、其他 provider 不重试；恢复旧会话不等于允许在新供应商发送。补了真实执行分片的模拟用例。另一个 `connect/app_server.rs` 的 `willRetry` / 失败回合判断是不同问题，本轮未捆绑。 | [局部参考差异](../../output/contributions-20261124/legacy-provider-local.patch) 可应用于上游，但不是完整 PR：上游请求封装与 fork 不同，需要覆盖真实入口和生成物。实机验收应用旧 `openai` 会话确认打开、发送边界和远程不受影响。建议 PR 标题：`fix(codex): preserve legacy OpenAI thread recovery under managed routing`。 |
| Windows 调试监听 | 已确认原监听进程退出且仍持有进程句柄时，只忽略该 PID 的残留记录；其他 PID、查询失败都继续阻止启动。4 个监听单测通过。 | [windows-listener.patch](../../output/contributions-20261124/windows-listener.patch) 可干净应用。Issue 先跟进 [#3074](https://github.com/BigPizzaV3/CodexPlusPlus/issues/3074)，不重复开票。没复现真实 Windows TCP 残留前先不投稿；建议 PR 标题：`fix(windows): ignore stale listener records for the verified process after exit`。 |
| 任务板项目名 | 原生项目显示名称，候选仍保留路径作标识；Windows 大小写、分隔符变体去重，共享目录保留多个名称，近期目录和系统选文件夹保留。渲染行为及本地 Rust `dispatch` 读状态、旧格式回退用例通过。 | [旧候选与验证](../../output/task-board-projects-pr-20261122/verification.md) 保留；目前上游 `task_board.rs` 和集成测试已改版，两处补丁冲突。先在最新上游复现「项目还存在但菜单只展示目录」再适配。建议 PR 标题：`fix(task-board): show native project names in the picker`。 |
| 微信失败队列 | 只统计同一联系人中位于失败消息之后的待处理项；另一联系人仍能调度。提取统计函数并加测试；本地已有跳转、重试与跳过入口，没有向真实微信发送消息。 | 新版上游已拆出 `WeixinPage.tsx`，未找到本地 Manager 的失败列表入口。需要先确认上游希望在哪个页面恢复该能力，再拆分，不直接搬 `App.tsx`。建议 Issue：同一联系人的失败消息会阻塞后续，但页面难发现失败原因；应区分被阻塞和仍可执行的消息。 |

## 证据与发布门禁

- 本地 67 项前端定向测试通过。随后 [Manager 全量前端测试](../../output/contributions-20261124/local-frontend-tests.log) 为 2521 通过、2 跳过、0 失败；TypeScript 和两项注入产物一致性检查均通过。复用了本地已编译的 debug 测试程序，串行运行 23 项 Rust 单测和 20 项任务板集成测试，全部通过；没有编译正式 EXE。
- 两份重置券补丁及 Windows 补丁分别通过 `git apply --cached --check`；两个重置券候选的 `git diff --check` 通过。最新上游 Rust 离线检查缺未缓存的 `ClaudeMom` 固定提交 `e341a973307052d557f3e78e167b7caa220db827`，未安装依赖。补丁可应用不代表已在上游通过测试。
- 上游可运行时，先串行跑 `cargo test --locked -p codex-plus-core --lib gateway::reset_credits:: -- --test-threads=1`；冷却另跑 `gateway::key_pool::`，监听另跑 `debug_port_released_`，并完成对应实机确认。正式投稿按仓库规则等成功的发布证据及用户新版验收。不要上传本地账号、截图、真实调用日志或混合工作树。
