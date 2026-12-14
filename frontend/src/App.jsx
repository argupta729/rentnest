import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import Footer from './components/Footer'
import About from './pages/About'
import Faq from './pages/Faq'
import Contact from './pages/Contact'
import Navbar from './components/Navbar'
import SessionProvider from './components/SessionProvider'
import { Failure, Loading } from './components/Feedback'
import { useSession } from './hooks/session'
import Home from './pages/Home'
import Properties from './pages/Properties'
import PropertyDetails from './pages/PropertyDetails'
import Account from './pages/Login'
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
  const { pathname, hash } = useLocation()
  const previousPath = useRef(pathname)
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    if (!hash) window.scrollTo(0, 0)
    document.getElementById('main-content')?.focus({ preventScroll: true })
  }, [pathname, hash])

  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Navbar />
    <main id="main-content" tabIndex="-1">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="/faq" element={<Faq />} />
        <Route path="/contact" element={<Contact />} />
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
    <Footer />
  </>
}

export default function App() {
  return <BrowserRouter><SessionProvider><Site /></SessionProvider></BrowserRouter>
}
