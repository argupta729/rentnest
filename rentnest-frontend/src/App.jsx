import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import Navbar from './components/Navbar'
import SessionProvider from './components/SessionProvider'
import { Failure, Loading } from './components/Feedback'
import { useSession } from './session'
import Home from './pages/Home'
import Properties from './pages/Properties'
import PropertyDetails from './pages/PropertyDetails'
import Account from './pages/login'
import Dashboard from './pages/Dashboard'
import ListingForm from './pages/ListingForm'
import Inquiries from './pages/Inquiries'

function Protected({ children, ownerOnly = false }) {
  const { user, pending, sessionError, restore } = useSession()
  const { pathname } = useLocation()
  if (pending || sessionError) return <section className="shell page-section">
    {pending ? <Loading>Checking your session…</Loading> : <Failure message={sessionError} retry={() => restore()} />}
  </section>
  if (!user) return <Navigate to="/login" state={{ from: pathname }} replace />
  if (ownerOnly && user.role !== 'owner') return <Navigate to="/dashboard" replace />
  return children
}

function Site() {
  const { pathname } = useLocation()
  const previousPath = useRef(pathname)
  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    window.scrollTo(0, 0)
    document.getElementById('main-content')?.focus({ preventScroll: true })
  }, [pathname])

  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Navbar />
    <main id="main-content" tabIndex="-1">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/properties" element={<Properties />} />
        <Route path="/properties/:id" element={<PropertyDetails />} />
        <Route path="/login" element={<Account key="login" />} />
        <Route path="/register" element={<Account key="register" register />} />
        <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
        <Route path="/dashboard/inquiries" element={<Protected><Inquiries /></Protected>} />
        <Route path="/dashboard/listings/new" element={<Protected ownerOnly><ListingForm /></Protected>} />
        <Route path="/dashboard/listings/:id/edit" element={<Protected ownerOnly><ListingForm /></Protected>} />
        <Route path="*" element={<section className="shell page-section"><h1>Page not found</h1>
          <Link className="button button-primary" to="/properties">Browse homes</Link></section>} />
      </Routes>
    </main>
    <footer className="site-footer"><div className="shell">
      <Link to="/" className="wordmark"><span className="brand-mark" aria-hidden="true">⌂</span>RentNest</Link>
      <Link to="/properties">Find a home</Link>
    </div></footer>
  </>
}

export default function App() {
  return <BrowserRouter><SessionProvider><Site /></SessionProvider></BrowserRouter>
}
