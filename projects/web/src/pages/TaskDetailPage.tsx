import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { StatusBadge } from '../components/StatusBadge'
import type { Handoff, HandoffResult, Task, WorkflowDefinition } from '../types'

export function TaskDetailPage() {
  const { taskId } = useParams()
  const [task, setTask] = useState<Task | null>(null)
  const [workflow, setWorkflow] = useState<WorkflowDefinition | null>(null)
  const [handoffs, setHandoffs] = useState<Handoff[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<HandoffResult>('passed')
  const [summary, setSummary] = useState('')

  const load = useCallback(async () => {
    if (!taskId) return
    try {
      const [nextTask, nextWorkflow, nextHandoffs] = await Promise.all([
        api.getTask(taskId),
        api.getWorkflow(),
        api.listHandoffs(taskId),
      ])
      setTask(nextTask)
      setWorkflow(nextWorkflow)
      setHandoffs(nextHandoffs)
      setError('')
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value))
    } finally {
      setLoading(false)
    }
  }, [taskId])

  useEffect(() => {
    if (!taskId) return
    let cancelled = false
    Promise.all([api.getTask(taskId), api.getWorkflow(), api.listHandoffs(taskId)])
      .then(([nextTask, nextWorkflow, nextHandoffs]) => {
        if (cancelled) return
        setTask(nextTask)
        setWorkflow(nextWorkflow)
        setHandoffs(nextHandoffs)
        setError('')
      })
      .catch((value: unknown) => {
        if (cancelled) return
        setError(value instanceof Error ? value.message : String(value))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [taskId])

  async function act(kind: 'start' | 'run' | 'complete' | 'resume') {
    if (!taskId || busy) return
    setBusy(true)
    setError('')
    try {
      if (kind === 'start') await api.startTask(taskId)
      else if (kind === 'run') await api.runTask(taskId)
      else if (kind === 'resume') await api.resumeTask(taskId)
      else await api.completeManual(taskId)
      await load()
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value))
    } finally {
      setBusy(false)
    }
  }

  async function submitHandoff(event: FormEvent) {
    event.preventDefault()
    if (!taskId || busy) return
    setBusy(true)
    setError('')
    try {
      await api.submitHandoff(taskId, { result, summary: summary.trim() })
      setSummary('')
      await load()
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value))
    } finally {
      setBusy(false)
    }
  }

  if (loading && !task) return <div className="empty">加载中…</div>
  if (!task) {
    return (
      <section>
        <div className="alert">{error || '任务不存在。'}</div>
        <Link className="button secondary" to="/">返回任务列表</Link>
      </section>
    )
  }

  const node = workflow?.nodes.find((item) => item.id === task.state.currentNodeId)
  const isManualWaiting = task.state.status === 'in_progress'
    && node?.kind === 'manual'
    && task.state.currentAction === null

  return (
    <section>
      <div className="page-head">
        <div>
          <Link className="back" to="/">← 返回任务列表</Link>
          <h1>{task.title}</h1>
          <p>{task.description || '无描述'}</p>
        </div>
        <button className="button secondary" onClick={() => { setLoading(true); void load() }} disabled={loading}>刷新</button>
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="grid two">
        <div className="card">
          <h2>状态</h2>
          <dl className="facts">
            <dt>整体</dt><dd><StatusBadge value={task.state.status} /></dd>
            <dt>当前节点</dt><dd>{node?.title || '—'} <span className="muted">{node?.id || ''}</span></dd>
            <dt>当前动作</dt><dd>{task.state.currentAction ? <StatusBadge value={task.state.currentAction} /> : '—'}</dd>
            <dt>返工次数</dt><dd>{Object.entries(task.state.reworkCounts).map(([key, value]) => `${key}: ${value}`).join('，') || '0'}</dd>
            <dt>技术失败</dt><dd>{task.state.failedCount}</dd>
            <dt>更新时间</dt><dd>{new Date(task.updatedAt).toLocaleString()}</dd>
          </dl>
          {task.state.blockedReason && (
            <div className="alert warning">
              <strong>已阻断：</strong>{task.state.blockedReason}
            </div>
          )}
          <div className="actions">
            {task.state.status === 'pending' && (
              <button className="button" onClick={() => void act('start')} disabled={busy}>启动任务</button>
            )}
            {task.state.status === 'in_progress' && task.state.currentAction && (
              <button className="button" onClick={() => void act('run')} disabled={busy}>执行当前动作</button>
            )}
            {isManualWaiting && (
              <button className="button" onClick={() => void act('complete')} disabled={busy}>完成人工节点</button>
            )}
            {task.state.status === 'blocked' && (
              <button className="button" onClick={() => void act('resume')} disabled={busy}>恢复任务</button>
            )}
          </div>
        </div>

        <div className="card">
          <h2>节点</h2>
          <ol className="node-list">
            {(workflow?.nodes || []).map((item) => {
              const state = task.state.nodes[item.id]
              const current = item.id === task.state.currentNodeId
              return (
                <li key={item.id} className={current ? 'current' : ''}>
                  <div>
                    <strong>{item.title}</strong> <span className="muted">{item.id}</span>
                  </div>
                  <div className="node-meta">
                    <StatusBadge value={item.kind} />
                    <StatusBadge value={state?.status || 'pending'} />
                    {state?.attempts ? <span className="muted">尝试 {state.attempts}</span> : null}
                  </div>
                  {state?.lastError && <div className="muted error-text">{state.lastError}</div>}
                </li>
              )
            })}
          </ol>
        </div>
      </div>

      {task.state.status === 'in_progress' && task.state.currentAction && (
        <form className="card" onSubmit={submitHandoff}>
          <h2>手动提交 handoff</h2>
          <p className="muted">用于人工或外部 Agent 提交当前动作的结论；自动执行可直接点“执行当前动作”。</p>
          <div className="form-row">
            <label>
              结论
              <select value={result} onChange={(event) => setResult(event.target.value as HandoffResult)}>
                <option value="passed">通过</option>
                <option value="rejected">拒绝</option>
                <option value="needs_human">需人工</option>
                <option value="error">错误</option>
              </select>
            </label>
            <label className="grow">
              摘要
              <input value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="说明本次动作的结果或原因" />
            </label>
            <button className="button" type="submit" disabled={busy || !summary.trim()}>提交</button>
          </div>
        </form>
      )}

      <div className="card">
        <h2>Handoff 记录</h2>
        {handoffs.length === 0 ? (
          <div className="empty">还没有 handoff。</div>
        ) : (
          <ul className="handoff-list">
            {handoffs.map((handoff) => (
              <li key={`${handoff.nodeId}-${handoff.action}-${handoff.generatedAt}`}>
                <div>
                  <strong>{handoff.nodeId}</strong>
                  <span className="muted"> / {handoff.action}</span>
                  <StatusBadge value={handoff.result} />
                </div>
                <p>{handoff.summary || '—'}</p>
                <small className="muted">{new Date(handoff.generatedAt).toLocaleString()}</small>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
