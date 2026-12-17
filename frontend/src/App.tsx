import { useEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, NavLink, Outlet, Route, Routes, useLocation, useNavigationType, useParams } from 'react-router-dom'
import { AuthProvider } from './auth'
import { useAuth } from './auth-context'
import { api, EMAIL_AUTH_ENABLED } from './api'
import { ErrorDisplay } from './components'
import { RoleGuard } from './routes'
import { pages, queues } from './page-routes'
import Login from './Login'
import { EmailPassword, LinkEmail } from './EmailLogin'
import { Landing, Explorer } from './public-pages'
import ChallengeDetail from './ChallengeDetail'
import SubmitChallenge from './SubmitChallenge'
import { MyChallenges, Notifications } from './citizen-pages'
import { AccountProvisioning, AdminQueue } from './admin-pages'
import { DepartmentProfile, ProjectWorkspace, UniversityInbox } from './university-pages'
import { IndustryDashboard } from './industry-pages'
import { GovernmentAnalytics } from './government-pages'
function NotificationsBadge() {
  const {user} = useAuth(); const [count,setCount] = useState<number | null>(null); const [error,setError] = useState<unknown>(null)
  useEffect(() => {
    if (!user) return
    let active = true; let running = false; let pending = false
    const poll = async () => {
      if (running) { pending = true; return }
      pending = false
      running = true
      try {
        let page = 0, unread = 0, last = false
        while (!last && active) { const result = await api.notifications({page, size: 100}); unread += result.content.filter(n => !n.readAt).length; last = result.last; page++ }
        if (active) { setCount(unread); setError(null) }
      } catch (err) { if (active) setError(err) } finally {
        running = false
        if (active && pending) void poll()
      }
    }
    const changed = () => void poll(); window.addEventListener('notifications-changed', changed)
    void poll(); const timer = setInterval(() => void poll(), 60000)
    return () => {active = false; clearInterval(timer); window.removeEventListener('notifications-changed', changed)}
  }, [user])
  const summary = error ? 'count unavailable' : count === null ? 'loading updates' : `${count} unread`
  return <><NavLink to="/notifications" aria-label={`Notifications (${summary})`}>Notifications <span role="status">({summary})</span></NavLink><ErrorDisplay error={error}/></>
}
function Layout() {
  const {user, logout} = useAuth()
  const {pathname} = useLocation()
  const navigation = useNavigationType()
  const main = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)
  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    if (navigation === 'POP') return
    main.current?.focus({preventScroll:true})
    if (window.scrollY) window.scrollTo(0, 0)
  }, [pathname, navigation])
  const navPages = pages.filter(p => p.path !== '/notifications' && !p.path.includes(':') && (!p.roles || (user && p.roles.includes(user.role))))
  return <>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="site-header">
      <div className="site-masthead">
        <Link className="site-title" to="/">Societal Innovation Platform</Link>
        <div className="site-account">
          {user ? <>
            <span>{user.name} ({user.role})</span>
            {EMAIL_AUTH_ENABLED && user.emailEnrollmentAvailable && <Link to="/link-email">Link email</Link>}
            <button onClick={logout}>Log out</button>
            <NotificationsBadge key={user.id}/>
          </> : <Link to="/login">Login / Register</Link>}
        </div>
      </div>
      <nav className="site-nav" aria-label="Main">
        <ul>{navPages.map(p => <li key={p.path}>
          <NavLink to={p.path} end>{p.path === '/' ? 'Home' : p.title}</NavLink>
        </li>)}</ul>
      </nav>
    </header>
    <main ref={main} id="main-content" className="site-content" tabIndex={-1}><Outlet/></main>
  </>
}
function Placeholder({title}: {title: string}) { const params = useParams(); return <><h1>{title}</h1><p>This page will be implemented in a later milestone.</p>{Object.entries(params).map(([key,value]) => <p key={key}>{key}: {value}</p>)}</> }
function PageContent({path, title}: {path: string; title: string}) {
  if (queues.some(q => q.path === path)) return <AdminQueue/>
  switch (path) {
    case '/': return <Landing/>
    case '/explore': return <Explorer/>
    case '/challenges/:id': return <ChallengeDetail/>
    case '/submit': return <SubmitChallenge/>
    case '/my-challenges': return <MyChallenges/>
    case '/notifications': return <Notifications/>
    case '/admin/accounts': return <AccountProvisioning/>
    case '/universities/:id/departments': return <DepartmentProfile/>
    case '/university/inbox': return <UniversityInbox/>
    case '/projects/:id': return <ProjectWorkspace/>
    case '/industry': return <IndustryDashboard/>
    case '/government': return <GovernmentAnalytics/>
    default: return <Placeholder title={title}/>
  }
}
export function AppRoutes() {
  return <Routes><Route element={<Layout/>}><Route path="/login" element={<Login/>}/>
    {EMAIL_AUTH_ENABLED && <>
      <Route path="/activate-account" element={<EmailPassword key="activation"/>}/>
      <Route path="/reset-password" element={<EmailPassword key="reset" reset/>}/>
      <Route element={<RoleGuard roles={['CITIZEN','UNIVERSITY','INDUSTRY']}/>}><Route path="/link-email" element={<LinkEmail/>}/></Route>
    </>}
    <Route path="/not-allowed" element={<><h1>Not allowed</h1><p>Your role cannot access this page.</p><Link to="/">Return home</Link></>}/>{pages.map(p => p.roles ? <Route key={p.path} element={<RoleGuard roles={p.roles}/>}><Route path={p.path} element={<PageContent path={p.path} title={p.title}/>}/></Route> : <Route key={p.path} path={p.path} element={<PageContent path={p.path} title={p.title}/>}/>)}<Route path="*" element={<h1>Page not found</h1>}/></Route></Routes>
}
export default function App() { return <BrowserRouter><AuthProvider><AppRoutes/></AuthProvider></BrowserRouter> }
