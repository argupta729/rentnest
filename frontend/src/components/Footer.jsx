import { Link } from 'react-router-dom'
import { useSession } from '../hooks/session'

const groups = [
  ['Explore', [['Home', '/'], ['Find a home', '/properties'], ['About Us', '/about'], ['FAQs', '/faq']]],
  ['Property types', [['Apartments', '/properties?property_type=Apartment'], ['Villas', '/properties?property_type=Villa'], ['Houses', '/properties?property_type=House'], ['Studios', '/properties?property_type=Studio']]],
  ['For owners', [['List a home', '/dashboard/listings/new'], ['Owner dashboard', '/dashboard'], ['Owner FAQs', '/faq#owners']]],
  ['Support', [['Contact Us', '/contact'], ['Account FAQs', '/faq#support']]],
]

export default function Footer() {
  const { user } = useSession()
  return <footer className="site-footer rich-footer"><div className="shell">
    <div className="footer-grid">
      <div className="footer-brand">
        <Link to="/" className="wordmark"><span className="brand-mark" aria-hidden="true">⌂</span>RentNest</Link>
        <p>Explore rental homes, save a shortlist, and speak directly with property owners.</p>
      </div>
      {groups.map(([title, links]) => <nav key={title} aria-label={`Footer ${title.toLowerCase()}`}>
        <p className="footer-heading">{title}</p>
        <ul>{links.filter(([, to]) => to !== '/dashboard' || user?.role !== 'tenant')
          .map(([label, to]) => <li key={to}><Link to={to}>{label}</Link></li>)}</ul>
      </nav>)}
    </div>
    <div className="footer-bottom">
      <small>
        © {new Date().getFullYear()} RentNest · Maintained by{' '}
        <a href="https://github.com/argupta729" target="_blank" rel="noopener noreferrer">Aryan Gupta</a>
      </small>
      <Link to="/about#contributors">Maintainer &amp; contributors</Link>
    </div>
  </div></footer>
}
