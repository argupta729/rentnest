import { Link, useNavigate } from 'react-router-dom'

const cities = ['Bengaluru', 'Mumbai', 'Pune']

export default function Home() {
  const navigate = useNavigate()

  function search(event) {
    event.preventDefault()
    const query = new URLSearchParams()
    const text = new FormData(event.currentTarget).get('q').trim()
    if (text) query.set('q', text)
    navigate('/properties' + (query.size ? '?' + query : ''))
  }

  return (
    <>
      <section className="hero shell">
        <div className="hero-copy">
          <p className="eyebrow">Rentals in India</p>
          <h1>Find a place<br />to <em>feel at home.</em></h1>
          <p className="hero-description">Explore rentals by city, neighbourhood, and the space you need.</p>
          <form className="hero-search" onSubmit={search}>
            <label htmlFor="home-search">Where are you looking?</label>
            <div>
              <input id="home-search" name="q" maxLength="100" placeholder="City or neighbourhood" />
              <button className="button button-primary">Search homes</button>
            </div>
          </form>
        </div>
        <div className="hero-image">
          <img src="/homes/hero.jpg" alt="Sunlit living room with warm wood finishes" fetchPriority="high" />
        </div>
      </section>
      <section className="shell home-cities" aria-labelledby="browse-cities">
        <h2 id="browse-cities">Browse by city</h2>
        <div className="city-grid">
          {cities.map(city => <Link to={'/properties?city=' + encodeURIComponent(city)} key={city}>
            {city}<span aria-hidden="true">↗</span>
          </Link>)}
        </div>
      </section>
      <section className="shell owner-callout" aria-labelledby="owner-callout">
        <div><h2 id="owner-callout">Have a place to rent?</h2>
          <p>Publish a listing and reply to tenant inquiries from your inbox.</p></div>
        <Link className="button button-outline" to="/dashboard/listings/new">List a home</Link>
      </section>
    </>
  )
}
