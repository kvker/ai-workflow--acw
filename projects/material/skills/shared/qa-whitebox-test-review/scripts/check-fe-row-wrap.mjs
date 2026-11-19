#!/usr/bin/env node
/**
 * 前端横向字段行换行候选扫描（启发式辅助，仅用于白盒审查提示候选点）。
 *
 * 用途：在 React Native / TSX 中提示“横向排列且未声明 flexWrap，但其 JSX 子树内使用了定宽子项样式”的位置，
 * 供审查者按 references/fe-ui-consistency.md 人工核对窄屏是否溢出或挤压。
 *
 * 说明：
 * - 只覆盖 .tsx / .jsx；Vue / Less / 小程序模板需按 reference 人工核对。
 * - 只输出候选，不判定通过或不通过，退出码恒为 0；未命中不代表通过。
 *
 * 用法：node check-fe-row-wrap.mjs <文件或目录> [更多路径...]
 */
import fs from 'node:fs'
import path from 'node:path'

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'ios', 'android', 'Pods', 'vendor', 'coverage'])
const TSX_EXTENSIONS = new Set(['.tsx', '.jsx'])
const ROW_STYLE_NAMES = new Set([
  'flex', 'flexRow', 'flexRow1', 'flexRowBetween', 'flexRowBetweenBase', 'flexHCenter', 'flexCenter',
  'flexRight', 'flexHEnder', 'flexHStart', 'flexJCEnd', 'row',
])
const MAX_ELEMENT_WINDOW = 6000

function collectFiles(targets) {
  const files = []
  for (const target of targets) {
    const stat = fs.existsSync(target) ? fs.statSync(target) : undefined
    if (!stat) continue
    if (stat.isFile()) {
      if (TSX_EXTENSIONS.has(path.extname(target))) files.push(target)
      continue
    }
    const stack = [target]
    while (stack.length > 0) {
      const dir = stack.pop()
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) stack.push(path.join(dir, entry.name))
        } else if (TSX_EXTENSIONS.has(path.extname(entry.name))) {
          files.push(path.join(dir, entry.name))
        }
      }
    }
  }
  return files.sort()
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 解析文件中全部 StyleSheet.create 块，返回 样式名 -> 样式体。 */
function parseStyleSheets(text) {
  const styles = new Map()
  const marker = /StyleSheet\.create\(\s*\{/g
  let markerMatch
  while ((markerMatch = marker.exec(text)) !== null) {
    let index = markerMatch.index + markerMatch[0].length
    let depth = 1
    while (index < text.length && depth > 0) {
      const char = text[index]
      if (char === '{') depth += 1
      else if (char === '}') depth -= 1
      else if (depth === 1) {
        const nameMatch = /^([A-Za-z_$][\w$]*)\s*:\s*\{/.exec(text.slice(index, index + 120))
        if (nameMatch) {
          index += nameMatch[0].length
          const bodyStart = index
          let bodyDepth = 1
          while (index < text.length && bodyDepth > 0) {
            if (text[index] === '{') bodyDepth += 1
            else if (text[index] === '}') bodyDepth -= 1
            index += 1
          }
          styles.set(nameMatch[1], text.slice(bodyStart, index - 1))
          continue
        }
      }
      index += 1
    }
    marker.lastIndex = index
  }
  return styles
}

/** 只认样式体顶层的 width，避免把 shadowOffset: { width: 0 } 这类嵌套属性误判为定宽。 */
function hasTopLevelFixedWidth(body) {
  let depth = 0
  let index = 0
  while (index < body.length) {
    const char = body[index]
    if (char === '{' || char === '[' || char === '(') depth += 1
    else if (char === '}' || char === ']' || char === ')') depth -= 1
    else if (depth === 0) {
      const entry = /^([A-Za-z_$][\w$]*)\s*:\s*([^,;\n}]*)/.exec(body.slice(index))
      if (entry) {
        if (entry[1] === 'width' && /^(w\(|\d|['"][0-9.]+)/.test(entry[2].trim())) return true
        index += entry[0].length
        continue
      }
    }
    index += 1
  }
  return false
}

/** 从 <View 开始截取该元素子树，尽量只在本行内部找定宽子项。 */
function elementWindowEnd(text, startIndex) {
  let index = startIndex
  let depth = 0
  let entered = false
  while (index < text.length && index - startIndex < MAX_ELEMENT_WINDOW) {
    const nextOpen = text.indexOf('<View', index)
    const nextClose = text.indexOf('</View', index)
    let next = -1
    let kind = ''
    if (nextOpen !== -1 && (nextClose === -1 || nextOpen < nextClose)) {
      next = nextOpen
      kind = 'open'
    } else if (nextClose !== -1) {
      next = nextClose
      kind = 'close'
    }
    if (next === -1) break
    if (kind === 'open') {
      const tagEnd = text.indexOf('>', next)
      if (tagEnd === -1) break
      if (text[tagEnd - 1] !== '/') {
        depth += 1
        entered = true
      }
      index = tagEnd + 1
    } else {
      depth -= 1
      index = next + '</View'.length
      if (entered && depth === 0) return next
    }
  }
  return Math.min(text.length, startIndex + 1500)
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

function scanFile(file) {
  const text = fs.readFileSync(file, 'utf8')
  const styles = parseStyleSheets(text)
  const fixedNames = new Set()
  for (const [name, body] of styles) {
    if (hasTopLevelFixedWidth(body)) fixedNames.add(name)
  }
  if (fixedNames.size === 0) return []

  const rowStyleNames = new Set(ROW_STYLE_NAMES)
  for (const [name, body] of styles) {
    if (/flexDirection\s*:\s*['"]row['"]/.test(body) && !/flexWrap/.test(body)) rowStyleNames.add(name)
  }
  const fixedPattern = new RegExp(
    `[A-Za-z_$][\\w$]*\\.(${[...fixedNames].map(escapeRegExp).join('|')})([^\\w]|$)`,
  )
  const rowNamePattern = new RegExp(`(^|[^\\w])(${[...rowStyleNames].map(escapeRegExp).join('|')})([^\\w]|$)`)

  const findings = []
  const styleArrayPattern = /style=\{\[([\s\S]{0,500}?)\]\}/g
  let match
  while ((match = styleArrayPattern.exec(text)) !== null) {
    const styleText = match[1]
    if (/flexWrap/.test(styleText)) continue
    const rowHit = rowNamePattern.exec(styleText)
    if (!rowHit) continue
    const tagStart = text.lastIndexOf('<', match.index)
    if (tagStart === -1 || !/^<View\b/.test(text.slice(tagStart, tagStart + 6))) continue
    const treeEnd = elementWindowEnd(text, tagStart)
    const childText = text.slice(match.index + match[0].length, treeEnd)
    if (!fixedPattern.test(childText)) continue
    findings.push({ line: lineOf(text, match.index), rowStyle: rowHit[2], snippet: match[0].replace(/\s+/g, ' ').slice(0, 90) })
  }

  const styleRefPattern = /style=\{[A-Za-z_$][\w$]*\.([A-Za-z_$][\w$]*)\}/g
  while ((match = styleRefPattern.exec(text)) !== null) {
    if (!rowStyleNames.has(match[1])) continue
    const tagStart = text.lastIndexOf('<', match.index)
    if (tagStart === -1 || !/^<View\b/.test(text.slice(tagStart, tagStart + 6))) continue
    const treeEnd = elementWindowEnd(text, tagStart)
    const childText = text.slice(match.index + match[0].length, treeEnd)
    if (!fixedPattern.test(childText)) continue
    findings.push({ line: lineOf(text, match.index), rowStyle: match[1], snippet: match[0] })
  }

  const fixedList = [...fixedNames].sort().join(', ')
  return findings.map((finding) => ({ ...finding, fixedList }))
}

const targets = process.argv.slice(2)
if (targets.length === 0) {
  console.error('用法：node check-fe-row-wrap.mjs <文件或目录> [更多路径...]')
  process.exit(2)
}

let total = 0
for (const file of collectFiles(targets)) {
  const findings = scanFile(file)
  if (findings.length === 0) continue
  total += findings.length
  console.log(`\n候选（需人工确认，不代表缺陷）：${file}`)
  for (const finding of findings) {
    console.log(`  - L${finding.line} 横向行样式 ${finding.rowStyle} 未声明 flexWrap，子树内使用定宽子项：${finding.snippet}`)
    console.log(`    定宽子项候选样式：${finding.fixedList}`)
  }
}

if (total === 0) {
  console.log('未发现候选；未命中不代表通过，Vue / 小程序模板仍需按 references/fe-ui-consistency.md 人工核对。')
} else {
  console.log(`\n共 ${total} 处候选。请按 references/fe-ui-consistency.md 用源码证据人工核对窄屏换行与字段容量，本脚本不判定通过与否。`)
}
