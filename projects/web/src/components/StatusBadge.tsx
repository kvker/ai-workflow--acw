const labels: Record<string, string> = {
  pending: '待开始',
  in_progress: '进行中',
  completed: '已完成',
  blocked: '已阻断',
  passed: '通过',
  rejected: '拒绝',
  needs_human: '需人工',
  error: '错误',
  work: '自动节点',
  manual: '人工节点',
  in: '进入',
  do: '执行',
  out: '出口',
}

export function StatusBadge({ value }: { value: string | null | undefined }) {
  const label = value ? labels[value] || value : '—'
  return <span className={`badge badge-${value || 'unknown'}`}>{label}</span>
}
