import type { Handoff, HandoffResult, Task, WorkflowDefinition } from './types'

const baseUrl = (import.meta.env.VITE_FLOW_SERVICE_BASE_URL || 'http://127.0.0.1:13104').replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers || {}),
    },
  })
  const text = await response.text()
  const payload: unknown = text ? JSON.parse(text) : null
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {}
    throw new ApiError(
      typeof error.message === 'string' ? error.message : `请求失败：${response.status}`,
      response.status,
      typeof error.code === 'string' ? error.code : 'HTTP_ERROR',
    )
  }
  return payload as T
}

export const api = {
  getWorkflow: () => request<WorkflowDefinition>('/api/workflow'),
  listTasks: () => request<{ tasks: Task[] }>('/api/tasks').then((result) => result.tasks),
  getTask: (taskId: string) => request<Task>(`/api/tasks/${encodeURIComponent(taskId)}`),
  createTask: (input: { title: string; description: string }) =>
    request<Task>('/api/tasks', { method: 'POST', body: JSON.stringify(input) }),
  startTask: (taskId: string) =>
    request<Task>(`/api/tasks/${encodeURIComponent(taskId)}/start`, { method: 'POST' }),
  runTask: (taskId: string) =>
    request<{ task: Task; handoff: Handoff }>(`/api/tasks/${encodeURIComponent(taskId)}/run`, { method: 'POST' }),
  completeManual: (taskId: string) =>
    request<Task>(`/api/tasks/${encodeURIComponent(taskId)}/complete`, { method: 'POST' }),
  resumeTask: (taskId: string) =>
    request<Task>(`/api/tasks/${encodeURIComponent(taskId)}/resume`, { method: 'POST' }),
  listHandoffs: (taskId: string) =>
    request<{ handoffs: Handoff[] }>(`/api/tasks/${encodeURIComponent(taskId)}/handoffs`)
      .then((result) => result.handoffs),
  submitHandoff: (taskId: string, input: { result: HandoffResult; summary: string }) =>
    request<{ task: Task; handoff: Handoff }>(`/api/tasks/${encodeURIComponent(taskId)}/handoff`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
}

export { baseUrl }

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
