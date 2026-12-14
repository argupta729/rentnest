import { useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useSession } from '../hooks/session'

export default function Navbar() {
  const navigate = useNavigate()
  const { user, pending, logout } = useSession()
  const [menuOpen, setMenuOpen] = useState(false)
  const [error, setError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const menuToggle = useRef(null)
  const closeMenu = () => setMenuOpen(false)

  async function handleLogout() {
    setSigningOut(true)
    setError('')
    try {
      await logout()
      closeMenu()
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <header className="site-header">
      <nav className="shell nav-inner" aria-label="Main navigation" onKeyDown={event => {
        if (event.key === 'Escape' && menuOpen) {
          closeMenu()
          menuToggle.current?.focus()
        }
      }}>
        <Link to="/" className="wordmark" onClick={closeMenu}>
          <span className="brand-mark" aria-hidden="true">⌂</span>
          RentNest
        </Link>
        <button ref={menuToggle} type="button" className="nav-toggle button button-outline"
          aria-expanded={menuOpen} aria-controls="navbarNav" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? 'Close' : 'Menu'}
        </button>
        <div className={menuOpen ? 'navbar-links show' : 'navbar-links'} id="navbarNav">
          <div className="nav-center">
            <NavLink to="/" end onClick={closeMenu}>Home</NavLink>
            <NavLink to="/properties" onClick={closeMenu}>Find a home</NavLink>
            <NavLink to="/about" onClick={closeMenu}>About Us</NavLink>
            <NavLink to="/contact" onClick={closeMenu}>Contact Us</NavLink>
          </div>
          <div className="nav-actions">
            {!pending && (user ? <>
              <NavLink to="/dashboard" end onClick={closeMenu}>{user.role === 'owner' ? 'My listings' : 'Saved homes'}</NavLink>
              <NavLink to="/dashboard/inquiries" onClick={closeMenu}>Inquiries</NavLink>
              <button type="button" className="button button-outline" disabled={signingOut} onClick={handleLogout}>
                {signingOut ? 'Signing out…' : 'Log out'}
              </button>
            </> : <>
              <NavLink to="/login" onClick={closeMenu}>Log in</NavLink>
              <Link to="/register" className="button button-primary" onClick={closeMenu}>Create account</Link>
            </>)}
          </div>
        </div>
      </nav>
      {error && <p className="shell notice error" role="alert">{error}</p>}
    </header>
  )
}
