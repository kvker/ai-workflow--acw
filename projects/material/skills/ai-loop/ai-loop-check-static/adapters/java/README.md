# Java 静态检查适配器

这是一个**可选示例**，不是框架默认能力。它演示如何把语言专用检查接入 `ai-loop-check-static`：

```bash
python3 .agents/skills/ai-loop-check-static/scripts/check_static.py \
  --workspace "$PWD" \
  --output /tmp/static-check.json \
  --adapter .agents/skills/ai-loop-check-static/adapters/java/compile_check.py
```

适配器契约：

- Python 脚本，接受 `--workspace` 和 `--output`；
- 输出 JSON，至少包含 `status`、`summary`、`repositories`、`static_issues`；
- 退出码 0 表示通过，非 0 表示命中风险或执行失败。

其他技术栈可以照此实现自己的适配器（TypeScript、Go、Python、Rust 等），不需要改核心 Skill。
