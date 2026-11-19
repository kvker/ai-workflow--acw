import { useEffect, useState } from 'react'
import { api } from '../api'
import { StatusBadge } from '../components/StatusBadge'
import type { WorkflowDefinition } from '../types'

export function WorkflowPage() {
  const [workflow, setWorkflow] = useState<WorkflowDefinition | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.getWorkflow()
      .then((value) => { if (active) setWorkflow(value) })
      .catch((value: unknown) => { if (active) setError(value instanceof Error ? value.message : String(value)) })
    return () => { active = false }
  }, [])

  if (error) return <div className="alert">{error}</div>
  if (!workflow) return <div className="empty">加载中…</div>

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>{workflow.name}</h1>
          <p>工作流 ID：<code>{workflow.id}</code>。节点按顺序推进，每个节点有进入、执行和出口三个动作。</p>
        </div>
      </div>
      <div className="workflow-list">
        {workflow.nodes.map((node, index) => (
          <div className="card node-card" key={node.id}>
            <div className="node-index">{index + 1}</div>
            <div className="grow">
              <h2>{node.title} <span className="muted">{node.id}</span></h2>
              <div className="node-meta"><StatusBadge value={node.kind} /></div>
              <dl className="facts compact">
                <dt>进入</dt><dd>{node.inSkill || '—'}</dd>
                <dt>执行</dt><dd>{node.doSkill || '—'}</dd>
                <dt>出口</dt><dd>{node.outSkill || '—'}</dd>
              </dl>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
