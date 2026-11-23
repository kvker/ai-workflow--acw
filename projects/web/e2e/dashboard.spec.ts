import { expect, test } from '@playwright/test'

const workflow = {
  id: 'default',
  name: '需求 → 开发 → 验证 → 发布',
  nodes: [
    { id: 'product', title: '产品', kind: 'work', inSkill: 'pm-in', doSkill: 'pm-do', outSkill: 'pm-out' },
    { id: 'archive', title: '归档', kind: 'manual' },
  ],
}

const task = {
  id: 'task-1',
  title: '示例任务',
  description: '演示任务',
  workflowId: 'default',
  state: {
    status: 'in_progress',
    currentNodeId: 'product',
    currentAction: 'do',
    blockedReason: null,
    nodes: { product: { status: 'in_progress', attempts: 2 } },
    reworkCounts: {},
    failedCount: 0,
    nodeRoundStartedAt: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

test('任务列表与详情展示工作流状态', async ({ page }) => {
  await page.route(/\/api\/workflow$/, (route) => route.fulfill({ json: workflow }))
  await page.route(/\/api\/tasks$/, (route) => {
    if (route.request().method() === 'POST') return route.fulfill({ json: task })
    return route.fulfill({ json: { tasks: [task] } })
  })
  await page.route(/\/api\/tasks\/task-1\/handoffs$/, (route) => route.fulfill({ json: { handoffs: [] } }))
  await page.route(/\/api\/tasks\/task-1$/, (route) => route.fulfill({ json: task }))

  await page.goto('/')
  await expect(page.getByRole('heading', { name: '任务' })).toBeVisible()
  await page.getByRole('link', { name: '示例任务' }).click()
  await expect(page.getByRole('heading', { name: '示例任务' })).toBeVisible()
  await expect(page.getByText('product').first()).toBeVisible()
  await expect(page.getByRole('button', { name: '执行当前动作' })).toBeVisible()
})
