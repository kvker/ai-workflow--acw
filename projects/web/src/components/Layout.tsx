import { NavLink } from 'react-router-dom'
import type { ReactNode } from 'react'

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">AI</span>
          <div>
            <strong>Workflow Board</strong>
            <small>通用工作流看板</small>
          </div>
        </div>
        <nav className="nav">
          <NavLink to="/" end>任务</NavLink>
          <NavLink to="/workflow">工作流</NavLink>
        </nav>
      </header>
      <main className="container">{children}</main>
      <footer className="footer">AI Workflow Meta-Framework · 示例前端</footer>
    </div>
  )
}
