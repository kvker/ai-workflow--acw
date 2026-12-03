# 执行计划

## 改动位置

| 文件 | 改动 |
|------|------|
| `projects/ai-service/test/git-identity-config.test.ts` | `（GitHub 公开资料邮箱）` → `dev@example.test` |
| `projects/ai-service/test/service-listening-urls.test.ts` | `172.16.x.x` → `10.20.30.40`；`192.168.x.x` → `192.168.10.20`，同步期望字符串 |
| `README.md` | 删除不存在的 `framework/meta` 行，状态改为已完成收敛 |
| `AGENTS.md` | 状态说明改为 `main` 为唯一开发分支 |
| `knowledge/overview.md` | 同步分支状态；token 提醒改为本仓库历史已核实无 token，原工作区轮换状态不再作为本仓库待确认项 |
| GitHub 仓库设置 | 补 description 与 topics，最后切换 public |

## 检查

1. 运行 `pnpm --dir projects/ai-service run typecheck`。
2. 用 `tsx --test` 运行两个受影响的测试文件。
3. 扫描全部 Git 对象：凭据模式、私钥头、敏感文件名。
4. 扫描工作树中的邮箱、内网地址和敏感文件名。
5. `gh repo view` 验证 visibility、description、topics、默认分支。
6. 未认证 `git ls-remote` 验证公开可读。

## 顺序

1. 文件与知识改动。
2. 本地检查。
3. 提交并推送。
4. 补 description / topics。
5. 全历史扫描。
6. 切换 public。
7. 公开后验证。
8. Review 与归档。
