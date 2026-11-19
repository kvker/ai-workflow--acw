---
name: dev-fetch-web-content
description: 在工作区中读取在线文档、API 文档或其他网页正文时使用；优先用本 skill 自带脚本抓取网页内容，静态页用基础脚本，SPA/JS 渲染页用 Playwright 增强脚本，未知 URL 时先搜索再抓取。
---

# 获取网页内容

## 适用场景

当任务需要以下能力时使用本 skill：

- 读取在线 API 文档、开放平台文档、技术规范、博客正文
- 从已知 URL 提取页面标题、正文、状态码等信息
- 处理普通静态页面，或需要 JavaScript 渲染的 SPA 页面
- 先搜索官方文档入口，再抓取目标页面内容

## 当前主仓中的使用方式

默认在工作区根目录执行命令，脚本路径统一使用：

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html.py "<URL>"
python skills/manual/dev-fetch-web-content/scripts/get_html_enhanced.py "<URL>"
```

如果当前目录已经在 `skills/manual/dev-fetch-web-content/` 下，也可以使用：

```bash
python scripts/get_html.py "<URL>"
python scripts/get_html_enhanced.py "<URL>"
```

## 推荐流程

### 1. 已知 URL：先用基础脚本

适用于静态网页、普通文档页、博客页、静态 API 文档。

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html.py "<URL>"
python skills/manual/dev-fetch-web-content/scripts/get_html.py "<URL>" --output-format text
python skills/manual/dev-fetch-web-content/scripts/get_html.py "<URL>" --timeout 60
python skills/manual/dev-fetch-web-content/scripts/get_html.py "<URL>" --user-agent "MyBot/1.0"
```

### 2. 页面内容过少或疑似 SPA：改用增强脚本

适用于以下情况：

- URL 包含 `#/`、`?_qrt=` 等前端路由参数
- 基础脚本抓到的正文很短，例如少于 50 个字符
- 页面主要内容依赖 JavaScript 渲染

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html_enhanced.py "<URL>" --use-playwright
python skills/manual/dev-fetch-web-content/scripts/get_html_enhanced.py "<URL>" --timeout 120 --use-playwright
```

### 3. 不知道具体 URL：先搜索，再抓取

- 优先搜索官方文档站、开放平台、供应商官网
- 找到明确文档页 URL 后，再回到本 skill 的脚本抓正文
- 如果当前会话自带网页搜索/读取能力，也可以先用这些能力定位 URL 或快速预览内容

## 依赖安装

### 基础脚本依赖

```bash
python -m pip install requests beautifulsoup4
```

### 增强脚本额外依赖

```bash
python -m pip install playwright
python -m playwright install
```

## 输出结果

脚本默认输出 JSON，适合后续继续解析：

```json
{
  "success": true,
  "url": "https://example.com",
  "status_code": 200,
  "title": "页面标题",
  "content": "网页正文内容...",
  "content_length": 1234
}
```

如果需要人类可读格式，使用：

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html.py "<URL>" --output-format text
```

## 常见场景

### 获取 API 文档正文

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html.py "https://api.example.com/docs" --output-format text
```

### 获取技术博客

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html.py "https://blog.example.com/article"
```

### 获取在线规范

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html.py "https://docs.example.com/standard"
```

### 获取 JavaScript 渲染页面

```bash
python skills/manual/dev-fetch-web-content/scripts/get_html_enhanced.py "https://open.italent.cn/..." --use-playwright
```

## 注意事项

- URL 必须包含协议头，如 `https://`
- URL 中含特殊字符时，用引号包裹
- 基础脚本和增强脚本默认超时都是 30 秒
- Playwright 模式通常建议使用 60–120 秒超时
- 需要登录、Cookie、Token 才能访问的页面，脚本默认无法直接获取完整内容
- 不要把敏感认证信息直接拼进 URL

## 选择规则

- **静态页面优先**：先用 `get_html.py`
- **疑似前端渲染**：再用 `get_html_enhanced.py --use-playwright`
- **不知道文档入口**：先搜索，再抓正文
- **脚本受限**：再考虑使用当前会话提供的网页读取能力做兜底
