import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth.js';

const NAV = [
  { to: '/', label: '概览', end: true },
  { to: '/search', label: '搜索' },
  { to: '/tasks', label: '刷新任务' },
  { to: '/downloads', label: '下载与上传' },
  { to: '/sites', label: '站点' },
  { to: '/storages', label: '存储' },
  { to: '/notifications', label: '通知' },
  { to: '/users', label: '用户', admin: true },
  { to: '/settings', label: '设置', admin: true },
];

export function Layout() {
  const { user, signOut } = useAuth();

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">M</span>
          <span className="brand-name">MagFlow</span>
        </div>
        <nav className="nav" aria-label="主导航">
          {NAV.filter((item) => !item.admin || user?.role === 'admin').map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? 'nav-item nav-item-active' : 'nav-item')}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="user-chip">
            <span className="avatar">{user?.displayName?.slice(0, 1).toUpperCase() ?? 'M'}</span>
            <span className="user-meta">
              <span className="user-name">{user?.displayName}</span>
              <span className="user-role">{user?.role === 'admin' ? '管理员' : '成员'}</span>
            </span>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
            退出登录
          </button>
        </div>
      </aside>

      <div className="main">
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
