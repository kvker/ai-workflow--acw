#!/usr/bin/env python3
"""
增强版网页内容抓取脚本
支持使用 Playwright 处理 JavaScript 渲染的页面
"""

import sys
import json
import argparse
import re
from urllib.parse import urlparse

# 先尝试导入基础依赖
try:
    import requests
    from bs4 import BeautifulSoup
except ImportError:
    print(json.dumps({
        "error": "缺少基础依赖包",
        "install_command": "python -m pip install requests beautifulsoup4"
    }))
    sys.exit(1)

# 尝试导入 Playwright（可选）
PLAYWRIGHT_AVAILABLE = False
try:
    from playwright.sync_api import sync_playwright
    PLAYWRIGHT_AVAILABLE = True
except ImportError:
    pass


def extract_metadata(soup):
    """提取页面元数据"""
    metadata = {}
    
    if soup.title:
        metadata['title'] = soup.title.string.strip() if soup.title.string else ""
    
    for meta in soup.find_all('meta'):
        name = meta.get('name') or meta.get('property') or meta.get('http-equiv')
        content = meta.get('content')
        if name and content and len(content) < 200:
            metadata[f'meta_{name}'] = content
    
    return metadata


def get_web_content_basic(url, timeout=30, user_agent=None):
    """使用 requests + BeautifulSoup 获取内容（基础方法）"""
    headers = {
        'User-Agent': user_agent or 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Accept-Encoding': 'gzip, deflate',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1'
    }

    try:
        response = requests.get(url, headers=headers, timeout=timeout, allow_redirects=True)
        response.raise_for_status()
        
        soup = BeautifulSoup(response.text, 'html.parser')
        
        # 移除不需要的标签
        for tag in soup(["script", "style", "noscript"]):
            tag.decompose()
        
        metadata = extract_metadata(soup)
        title = metadata.get('title', '')
        
        # 提取主要内容
        content = soup.get_text(separator='\n', strip=True)
        lines = [line.strip() for line in content.split('\n') if line.strip() and len(line.strip()) > 1]
        content = '\n'.join(lines)

        return {
            "success": True,
            "method": "basic",
            "url": response.url,
            "status_code": response.status_code,
            "title": title,
            "content": content,
            "content_length": len(content),
            "metadata": metadata
        }
    except Exception as e:
        return {
            "success": False,
            "method": "basic",
            "error": str(e),
            "url": url
        }


def get_web_content_playwright(url, timeout=30000, user_agent=None):
    """使用 Playwright 获取 JavaScript 渲染的内容"""
    if not PLAYWRIGHT_AVAILABLE:
        return {
            "success": False,
            "method": "playwright",
            "error": "Playwright 未安装",
            "install_command": "python -m pip install playwright && python -m playwright install"
        }
    
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()
            
            if user_agent:
                page.set_extra_http_headers({"User-Agent": user_agent})
            
            # 导航到页面并等待加载
            page.goto(url, wait_until="networkidle", timeout=timeout)
            
            # 等待一下让 JavaScript 执行
            page.wait_for_timeout(2000)
            
            # 获取页面内容
            title = page.title()
            content = page.evaluate('''() => {
                // 移除脚本和样式
                const elements = document.querySelectorAll('script, style, noscript');
                elements.forEach(el => el.remove());
                
                // 尝试找到主要内容
                const mainSelectors = [
                    'article',
                    'main',
                    '[role="main"]',
                    '.content',
                    '.main-content',
                    '.markdown-body',
                    'body'
                ];
                
                for (const selector of mainSelectors) {
                    const element = document.querySelector(selector);
                    if (element && element.textContent.length > 100) {
                        return element.textContent;
                    }
                }
                
                return document.body.textContent;
            }''')
            
            browser.close()
            
            # 清理内容
            lines = [line.strip() for line in content.split('\n') if line.strip() and len(line.strip()) > 1]
            content = '\n'.join(lines)
            
            return {
                "success": True,
                "method": "playwright",
                "url": url,
                "status_code": 200,
                "title": title,
                "content": content,
                "content_length": len(content)
            }
    except Exception as e:
        return {
            "success": False,
            "method": "playwright",
            "error": str(e),
            "url": url
        }


def format_text_output(result):
    """格式化文本输出"""
    if not result.get('success'):
        return f"❌ 错误: {result.get('error')}\nURL: {result.get('url', 'N/A')}"
    
    output = []
    output.append("=" * 80)
    output.append(f"📄 网页标题: {result.get('title', 'N/A')}")
    output.append(f"🔗 URL: {result.get('url', 'N/A')}")
    output.append(f"📊 状态码: {result.get('status_code', 'N/A')}")
    output.append(f"🔧 获取方式: {result.get('method', 'N/A')}")
    output.append(f"📏 内容长度: {result.get('content_length', 0)} 字符")
    
    metadata = result.get('metadata', {})
    if metadata and result.get('method') == 'basic':
        output.append("\n📋 页面元数据:")
        for key, value in list(metadata.items())[:5]:  # 只显示前5个
            if key.startswith('meta_') and value:
                key_name = key.replace('meta_', '').replace('_', ' ').title()
                output.append(f"  • {key_name}: {value[:80]}")
    
    output.append("=" * 80)
    output.append("\n📝 网页内容:")
    output.append("-" * 80)
    
    content = result.get('content', '')
    if content and len(content) > 50:
        max_length = 10000
        if len(content) > max_length:
            content = content[:max_length] + f"\n\n... (内容已截断，完整内容共 {len(content)} 字符)"
        output.append(content)
    else:
        output.append("⚠️  未能提取到有效内容或内容过少")
        if result.get('method') == 'basic' and PLAYWRIGHT_AVAILABLE:
            output.append("\n💡 建议：尝试使用 --use-playwright 参数处理 JavaScript 渲染的页面")
        elif not PLAYWRIGHT_AVAILABLE:
            output.append("\n💡 建议：安装 Playwright 处理 JavaScript 页面")
            output.append("   安装命令: python -m pip install playwright && python -m playwright install")
    
    output.append("-" * 80)
    return '\n'.join(output)


def main():
    parser = argparse.ArgumentParser(
        description='增强版网页内容抓取工具 - 支持 JavaScript 渲染页面',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog='''
示例:
  %(prog)s "https://example.com"                          # 基本模式（requests + BeautifulSoup）
  %(prog)s "https://example.com" --use-playwright        # 使用 Playwright（支持 JS 渲染）
  %(prog)s "https://example.com" --timeout 60            # 自定义超时时间
  %(prog)s "https://example.com" --output-format json     # JSON 格式输出

注意：
  • 默认使用基础模式，速度快但不支持 JavaScript 渲染
  • 对于 SPA（单页应用），建议使用 --use-playwright
  • Playwright 首次使用需要安装: python -m pip install playwright && python -m playwright install
        '''
    )
    parser.add_argument('url', help='要抓取的网页 URL')
    parser.add_argument('--timeout', type=int, default=30, help='请求超时时间（秒），默认 30')
    parser.add_argument('--user-agent', help='自定义 User-Agent')
    parser.add_argument('--output-format', choices=['json', 'text'], default='text',
                       help='输出格式：text 或 json，默认 text')
    parser.add_argument('--use-playwright', action='store_true',
                       help='使用 Playwright 处理 JavaScript 渲染的页面')

    args = parser.parse_args()

    # 验证 URL
    parsed = urlparse(args.url)
    if not parsed.scheme or not parsed.netloc:
        print("❌ 错误: 无效的 URL 格式")
        sys.exit(1)

    # 选择获取方式
    if args.use_playwright:
        if not PLAYWRIGHT_AVAILABLE:
            print("⚠️  警告: Playwright 未安装")
            print("   安装命令: python -m pip install playwright && python -m playwright install")
            print("\n将使用基础模式...")
        result = get_web_content_playwright(args.url, args.timeout * 1000, args.user_agent)
        
        # 如果 Playwright 失败，回退到基础模式
        if not result.get('success') and result.get('error') == 'Playwright 未安装':
            print("🔄 回退到基础模式...\n")
            result = get_web_content_basic(args.url, args.timeout, args.user_agent)
    else:
        result = get_web_content_basic(args.url, args.timeout, args.user_agent)
        
        # 如果内容很少，提示使用 Playwright
        if result.get('success') and result.get('content_length', 0) < 50 and PLAYWRIGHT_AVAILABLE:
            print("⚠️  检测到内容过少，可能是 JavaScript 渲染页面")
            print("💡 建议使用 --use-playwright 参数重新尝试\n")
            print("🔄 正在尝试使用 Playwright...\n")
            result_playwright = get_web_content_playwright(args.url, args.timeout * 1000, args.user_agent)
            if result_playwright.get('success') and result_playwright.get('content_length', 0) > 50:
                result = result_playwright

    # 输出结果
    if args.output_format == 'json':
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(format_text_output(result))

    sys.exit(0 if result.get('success') else 1)


if __name__ == '__main__':
    main()
