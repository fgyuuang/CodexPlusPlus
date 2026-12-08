# 2026-11-24 Fork 同步与上游合并进度

## GitHub 已完成

- [Fork 开发快照](https://github.com/fgyuuang/CodexPlusPlus/tree/codex/local-observability-snapshot-20261124)：`4b59674ab` 保存已核对的本地源码与测试，`01a600024` 修复干净检出没有本地预览夹具时的前端入口。未上传预览夹具、浏览器输出、开发日志、安装件或本机数据；未改 fork 默认分支。无预览夹具的快照使用已有依赖通过 `tsc --noEmit` 和 Vite 构建。
- [上游 PR #3269](https://github.com/BigPizzaV3/CodexPlusPlus/pull/3269)：最初从 fork 的 `codex/reset-credit-pending-retry`（`9563b70c9`）向上游 `main` 提出重置券修复，不重复 #3196 已有 ID 机制。只防止重试待确认操作收到 HTTP 拒绝后清掉原记录，不含旧冷却或观测功能。旧代码加入原样回归用例后失败，修复版用离线隔离测试程序运行全部 17 项重置券测试通过。测试直接包含候选模块，替换宿主认证和路径，不接触真实账号。合入 CI 换行测试修复后的最终状态见下。
- [原 Windows CI 修复 PR #3270](https://github.com/BigPizzaV3/CodexPlusPlus/pull/3270)：#3269 的 macOS、Linux CI 通过；Windows CI 在开始 Rust 之前，因 `lazy-pages.test.ts` 的 CSS 断言不接受 CRLF 而失败。[原运行](https://github.com/BigPizzaV3/CodexPlusPlus/actions/runs/45360042374)只有该前端测试失败；在未包含 #3269 的干净上游 Windows checkout 复现（4 通过、1 失败），独立修复后 5 通过。从 fork 的 `codex/lazy-pages-windows-line-endings`（`2d51a7888`）提交，只改测试匹配，不改产品。该提交已原样合入 #3269，#3270 已关闭；本地大合并候选也已包含这条测试修复。
- 回应了维护者在 [#3196 的合并说明](https://github.com/BigPizzaV3/CodexPlusPlus/pull/3196#issuecomment-7126550078)和 [#3198 的关闭说明](https://github.com/BigPizzaV3/CodexPlusPlus/pull/3198#issuecomment-7126549480)。#3195 已合并，没有待回复评论。#3198 的第三方 WorkBuddy Manager 不再作为上游内置供应商重提；版本校验留给拓展，自定义供应商仍是通用入口。

## 两项 CI 修复在 Fork 的合并

- [Fork 独立合并分支](https://github.com/fgyuuang/CodexPlusPlus/tree/codex/ci-reset-credit-integration-20261124) 已推送，远端 SHA 核对为 `cfaa3c8c4d65e7660bef3a7fed19a7ab562ccd9e`。两个父提交分别是 #3270 的 `2d51a7888` 和 #3269 的 `9563b70c9`。相对上游基线只改一个前端测试和一个 Rust 模块；没有改 fork 默认分支或未提交的大合并。
- 合并工作树的 CSS 实际为 CRLF，前端专项 5/5 通过；合并工作树的 Rust 模块文件与独立候选 SHA-256 一致，离线测试程序 17/17 通过。没有执行本地正式 Release 构建或部署。
- 按用户要求只保留一个 PR。把原 #3269 的 fork 分支和本地候选快进到已经验证的 `cfaa3c8c4`，不重做提交、不强推、不另开 PR。#3270 已关闭并说明后续在 #3269 审查。[合并后重跑的 CI](https://github.com/BigPizzaV3/CodexPlusPlus/actions/runs/45363204383) 在 Windows、macOS、Linux 全部通过。#3269 已解除草稿，GitHub 报告 `CLEAN` / `MERGEABLE`，尚未合入上游。上游仓库对当前账号仅授予 `READ`，需维护者执行合并。

## 本地合并

正式版查询结果为 `v2.8.0`，已在本地主线历史；上游 `main` 实际目标为 `675295343b4ce27171085b2ffe1cac34bfeda0cf`。本地提交快照后，在 [隔离工作树](../../output/fork-integration-20261124/upstream-merge) 的 `codex/upstream-integration-20261124` 上执行了 `merge --no-commit --no-ff`。合并基线为快照首提 `4b59674ab`；快照随后独立修复的可选预览已在合并候选的懒加载入口等效移植，不应再在未完成的合并上重复 merge。原工作树未切换，未把未完成的合并推到远端。

初始 87 个冲突文件，已解决并暂存 15 个，剩 72 个：[待解决路径](../../output/fork-integration-20261124/conflicts-remaining.txt)。首批保留上游前端懒加载、模块登记、保守缓存标记、日志写入保护及订阅模型严格同步；同时保留本地原生模型选择、额度日历与趋势、请求路由摘要。合并候选明确范围内的 [80 项前端定向测试](../../output/fork-integration-20261124/merge-frontend-final.log)通过，合并候选未通过全量门禁。已解决的 Rust 文件做了语法检查，不能替代编译或单测。注入 manifest 结构已合并，行数和生成物待分片冲突全部解决后重新组装，不能直接拿当前产物做发行。

下一批顺序：

1. 先解决 Rust 认证、受管会话、网关路由、重置券、配置与 IPC 的分歧，逐条核对 `docs/local-features.md`。以实机行为和回归为准，不整侧覆盖。上游 Rust 本地离线检查缺固定的 ClaudeMom 提交；等依赖可用后跑 crate 定向测试。
2. 对齐上游拆分后的管理器页面和注入分片，最后重建供应商编辑与总注入包，跑前端全量、类型检查、Rust 回归，再验收桌面。任务板本地项目名称及监听修复在合并候选自动合入，仍需随全量验收。
3. 上游按功能分批。额度、用量图表和相关界面变化优先以一个可独立验收的前端 PR 组织；仅带不可缺的契约。不要把可选上下文原文、第三方专用供应商、插件和本地兼容层放到这个 PR。旧冷却另提，等待其独立回归及 #3269 审查；其余状态见[独立修复召回](2026-11-24-independent-pr-recall.md)。
