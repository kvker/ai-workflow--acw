# 公开仓库准备

## 目标

将 `ai-workflow--acw` 整理为可公开的元框架仓库，并在 `main` 分支上切换为 public。

## 范围

- 清理测试与文档中的个人邮箱、真实内网地址和过时分支说明。
- 校正 `knowledge/overview.md` 中与本仓库历史不符的 token 提醒。
- 补齐 GitHub 仓库 description 与 topics。
- 扫描全部 Git 历史和工作树，确认没有凭据、密钥或 token。
- 切换仓库可见性为 public，并验证未认证访问。

## 非目标

- 不重写 Git 历史。作者邮箱 `（GitHub 公开资料邮箱）` 已公开在 GitHub 用户资料中，重写历史不会增加隐私保护，反而会改变全部提交 SHA。
- 不调整框架代码结构、包名、业务示例或依赖。
- 不删除 `artifacts/_archived/` 中的框架自身任务记录。

## 约束

- 只以 `main` 分支为发布范围；远端没有其他分支。
- 公开前必须完成全历史扫描，不能只看 HEAD。
- 公开操作不可完全撤回（可能被缓存或索引），因此放在最后一步。
- 现有私有网段判断逻辑要求测试地址属于 RFC1918，替换值必须保持该性质。

## 方案

采用最小改动：测试中的真实内网地址替换为中性 RFC1918 地址，个人邮箱替换为 `.test` 示例邮箱；文档按当前实际分支状态更新；公开前用全历史扫描作为安全门禁；先补仓库元数据，最后切换 visibility。

## 完成标准

- [ ] AC-1: 测试文件中的个人邮箱与真实内网地址已替换为中性示例，相关测试通过。
- [ ] AC-2: `README.md`、`AGENTS.md`、`knowledge/overview.md` 中 `framework/meta` 与 token 历史说明已按当前仓库事实修正。
- [ ] AC-3: GitHub 仓库 description 与 topics 已补齐，内容与仓库定位一致。
- [ ] AC-4: 全部 Git 历史与工作树扫描未发现凭据、私钥、API key 或 token；敏感文件名扫描无命中。
- [ ] AC-5: 仓库可见性为 public，默认分支为 `main`，未认证访问可读取仓库页面。
- [ ] AC-6: 变更后 `@ai-efficiency/service` 的 typecheck 与相关测试通过。
- [ ] AC-7: 变更已提交并推送到 `main`，本地 HEAD 与 `origin/main` 一致。
