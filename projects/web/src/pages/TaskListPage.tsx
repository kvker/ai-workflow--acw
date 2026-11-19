import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { StatusBadge } from '../components/StatusBadge'
import type { Task } from '../types'

export function TaskListPage() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try {
      setTasks(await api.listTasks())
      setError('')
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    api.listTasks()
      .then((items) => {
        if (cancelled) return
        setTasks(items)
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
  }, [])

  async function onCreate(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || creating) return
    setCreating(true)
    setError('')
    try {
      await api.createTask({ title: title.trim(), description: description.trim() })
      setTitle('')
      setDescription('')
      await load()
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value))
    } finally {
      setCreating(false)
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>任务</h1>
          <p>创建任务，按工作流节点推进；自动节点执行 Skill，人工节点由人完成。</p>
        </div>
        <button className="button secondary" onClick={() => { setLoading(true); void load() }} disabled={loading}>刷新</button>
      </div>

      <form className="card create-form" onSubmit={onCreate}>
        <div className="form-row">
          <label>
            标题
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：示例需求" />
          </label>
          <label className="grow">
            描述
            <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="可选" />
          </label>
          <button className="button" type="submit" disabled={creating || !title.trim()}>
            {creating ? '创建中…' : '创建任务'}
          </button>
        </div>
      </form>

      {error && <div className="alert">{error}</div>}

      <div className="card">
        {loading ? (
          <div className="empty">加载中…</div>
        ) : tasks.length === 0 ? (
          <div className="empty">还没有任务。创建第一条任务开始。</div>
        ) : (
          <table className="task-table">
            <thead>
              <tr>
                <th>任务</th>
                <th>状态</th>
                <th>当前节点</th>
                <th>返工</th>
                <th>更新时间</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id}>
                  <td>
                    <Link to={`/tasks/${task.id}`}>{task.title}</Link>
                    <div className="muted">{task.description || '—'}</div>
                  </td>
                  <td><StatusBadge value={task.state.status} /></td>
                  <td>
                    {task.state.currentNodeId || '—'}
                    {task.state.currentAction ? <span className="muted"> / {task.state.currentAction}</span> : null}
                  </td>
                  <td>{Object.values(task.state.reworkCounts).reduce((sum, value) => sum + value, 0)}</td>
                  <td className="muted">{formatTime(task.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

function formatTime(value: string) {
  return value ? new Date(value).toLocaleString() : '—'
}
