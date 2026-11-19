import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { TaskDetailPage } from './pages/TaskDetailPage'
import { TaskListPage } from './pages/TaskListPage'
import { WorkflowPage } from './pages/WorkflowPage'

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<TaskListPage />} />
          <Route path="/tasks/:taskId" element={<TaskDetailPage />} />
          <Route path="/workflow" element={<WorkflowPage />} />
          <Route path="*" element={<div className="empty">页面不存在。</div>} />
        </Routes>
      </Layout>
    </BrowserRouter>
  )
}
