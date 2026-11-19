#!/usr/bin/env python3
"""
网页内容抓取脚本
用于获取网页的 HTML 内容，支持处理 JavaScript 渲染的页面
"""

import sys
import json
import argparse
import re
from urllib.parse import urlparse, unquote

try:
    import requests
    from bs4 import BeautifulSoup
except ImportError:
    print(json.dumps({
        "error": "缺少依赖包，请运行: python -m pip install requests beautifulsoup4",
        "install_command": "python -m pip install requests beautifulsoup4"
    }))
    sys.exit(1)


def extract_metadata(soup):
    """提取页面元数据"""
    metadata = {}
    
    # 提取 title
    if soup.title:
        metadata['title'] = soup.title.string.strip() if soup.title.string else ""
    
    # 提取 meta 标签
    for meta in soup.find_all('meta'):
        name = meta.get('name') or meta.get('property') or meta.get('http-equiv')
        content = meta.get('content')
        if name and content:
            metadata[f'meta_{name}'] = content
    
    return metadata


def extract_main_content(soup):
    """提取页面主要内容"""
    # 移除不需要的标签
    for tag in soup(["script", "style", "noscript", "iframe", "nav", "footer", "header"]):
        tag.decompose()
    
    # 尝试找到主要内容区域
    content_selectors = [
        'article',
        'main',
        '[role="main"]',
        '.content',
        '.main-content',
        '.article-content',
        '.doc-content',
        '#content',
        '#main',
        '.markdown-body',
        '.api-doc',
        '.documentation',
        'body'
    ]
    
    main_element = None
    for selector in content_selectors:
        main_element = soup.select_one(selector)
        if main_element:
            # 检查是否有足够的内容
            text = main_element.get_text(separator='\n', strip=True)
            if len(text) > 100:
                break
    
    # 如果没找到主要内容区域，使用 body
    if not main_element:
        main_element = soup.find('body')
    
    if not main_element:
        return ""
    
    # 提取文本内容
    content = main_element.get_text(separator='\n', strip=True)
    
    # 清理内容
    lines = []
    for line in content.split('\n'):
        line = line.strip()
        # 过滤掉太短的行和纯符号行
        if line and len(line) > 1 and not re.match(r'^[\s\W]+$', line):
            lines.append(line)
    
    return '\n'.join(lines)


def format_text_output(result):
    """格式化文本输出"""
    if not result.get('success'):
        return f"❌ 错误: {result.get('error')}\nURL: {result.get('url', 'N/A')}"
    
    output = []
    output.append("=" * 80)
    output.append(f"📄 网页标题: {result.get('title', 'N/A')}")
    output.append(f"🔗 URL: {result.get('url', 'N/A')}")
    output.append(f"📊 状态码: {result.get('status_code', 'N/A')}")
    output.append(f"📏 内容长度: {result.get('content_length', 0)} 字符")
    
    # 显示元数据
    metadata = result.get('metadata', {})
    if metadata:
        output.append("\n📋 页面元数据:")
        for key, value in metadata.items():
            if key.startswith('meta_') and value:
                key_name = key.replace('meta_', '').replace('_', ' ').title()
                output.append(f"  • {key_name}: {value[:100]}")
    
    output.append("=" * 80)
    output.append("\n📝 网页内容:")
    output.append("-" * 80)
    
    content = result.get('content', '')
    if content:
        # 限制显示长度，避免输出过长
        max_length = 5000
        if len(content) > max_length:
            content = content[:max_length] + f"\n\n... (内容已截断，完整内容共 {len(content)} 字符)"
        output.append(content)
    else:
        output.append("⚠️  未能提取到有效内容")
        output.append("\n可能原因:")
        output.append("  • 页面使用 JavaScript 动态渲染（单页应用 SPA）")
        output.append("  • 页面需要登录或认证")
        output.append("  • 页面内容在 iframe 中")
        output.append("\n建议:")
        output.append("  • 尝试使用 MCP WebReader 工具")
        output.append("  • 使用 Selenium/Playwright 等工具处理 JavaScript 页面")
        output.append("  • 检查页面是否需要特定的请求头或 Cookie")
    
    output.append("-" * 80)
    return '\n'.join(output)


def get_web_content(url, timeout=30, user_agent=None):
    """
    获取网页内容

    Args:
        url: 网页 URL
        timeout: 超时时间（秒）
        user_agent: 自定义 User-Agent

    Returns:
        dict: 包含状态码、内容、标题等信息
    """
    headers = {
        'User-Agent': user_agent or 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Accept-Encoding': 'gzip, deflate',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1'
    }

    try:
        # 发送请求
        response = requests.get(url, headers=headers, timeout=timeout, allow_redirects=True)
        response.raise_for_status()

        # 解析 HTML
        soup = BeautifulSoup(response.text, 'html.parser')

        # 提取元数据
        metadata = extract_metadata(soup)
        
        # 提取标题
        title = metadata.get('title', '')
        
        # 提取主要内容
        content = extract_main_content(soup)

        return {
            "success": True,
            "url": response.url,
            "status_code": response.status_code,
            "title": title,
            "content": content,
            "content_length": len(content),
            "metadata": metadata
        }

    except requests.exceptions.Timeout:
        return {
            "success": False,
            "error": f"请求超时（{timeout}秒）",
            "url": url
        }
    except requests.exceptions.ConnectionError:
        return {
            "success": False,
            "error": "连接失败，请检查网络或 URL 是否正确",
            "url": url
        }
    except requests.exceptions.HTTPError as e:
        return {
            "success": False,
            "error": f"HTTP 错误: {e.response.status_code}",
            "url": url,
            "status_code": e.response.status_code
        }
    except Exception as e:
        return {
            "success": False,
            "error": f"未知错误: {str(e)}",
            "url": url
        }


def main():
    parser = argparse.ArgumentParser(
        description='网页内容抓取工具 - 获取网页标题、元数据和正文内容',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog='''
示例:
  %(prog)s "https://example.com"                          # 基本用法
  %(prog)s "https://example.com" --output-format text    # 文本格式输出（推荐）
  %(prog)s "https://example.com" --timeout 60            # 自定义超时时间
  %(prog)s "https://example.com" --user-agent "MyBot"    # 自定义 User-Agent
        '''
    )
    parser.add_argument('url', help='要抓取的网页 URL')
    parser.add_argument('--timeout', type=int, default=30, help='请求超时时间（秒），默认 30')
    parser.add_argument('--user-agent', help='自定义 User-Agent')
    parser.add_argument('--output-format', choices=['json', 'text'], default='text',
                       help='输出格式：text（人类可读）或 json（机器解析），默认 text')

    args = parser.parse_args()

    # 验证 URL
    parsed = urlparse(args.url)
    if not parsed.scheme or not parsed.netloc:
        print("❌ 错误: 无效的 URL 格式")
        print("   URL 必须包含协议（http:// 或 https://）")
        sys.exit(1)

    # 获取网页内容
    result = get_web_content(args.url, args.timeout, args.user_agent)

    # 输出结果
    if args.output_format == 'json':
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(format_text_output(result))

    sys.exit(0 if result.get('success') else 1)


if __name__ == '__main__':
    main()
