import { Link } from 'react-router-dom'

export default function About() {
  return <div className="shell page-section public-page">
    <section className="public-hero">
      <div>
        <p className="eyebrow">About RentNest</p>
        <h1>More room to find home.</h1>
        <p className="public-lead">RentNest brings rental listings and the conversations around them into one place.</p>
        <div className="public-actions">
          <Link className="button button-primary" to="/properties">Browse homes</Link>
          <Link className="button button-outline" to="/dashboard/listings/new">List a home</Link>
        </div>
      </div>
      <img src="/homes/hero.jpg" alt="Sunlit living room with timber finishes" />
    </section>
    <section className="public-band public-columns" aria-labelledby="story">
      <div><h2 id="story">Our story</h2><p>RentNest began as a collaborative project to make the first steps of a rental search clearer. We wanted tenants to compare homes and contact owners with the listing still in view.</p></div>
      <div><h2>Mission and vision</h2><p>Our mission is to make it straightforward to find and list a rental. We want renters and owners to start with clear information, useful photos, and a direct way to ask questions.</p></div>
    </section>
    <section className="public-band" aria-labelledby="works">
      <h2 id="works">How RentNest works</h2>
      <div className="public-columns">
        <div><h3>For tenants</h3><p>Filter homes by location, rent and furnishing. Save a shortlist, open a listing’s gallery, and ask the owner about a viewing.</p></div>
        <div><h3>For owners</h3><p>Publish homes with photos and details, update your listings, and reply to tenant inquiries from your dashboard.</p></div>
      </div>
    </section>
    <section className="public-band" aria-labelledby="values">
      <h2 id="values">What matters to us</h2>
      <div className="public-columns public-three">
        <div><h3>Transparency</h3><p>Make rent, photos, and listing details easy to find.</p></div>
        <div><h3>Simplicity</h3><p>Give each person a clear next step from search through inquiry.</p></div>
        <div><h3>Accessibility</h3><p>Design for keyboard navigation, readable forms, and screens of different sizes.</p></div>
      </div>
    </section>
    <section className="public-band" aria-labelledby="contributors">
      <h2 id="contributors">Maintainer &amp; contributors</h2>
      <div className="contributors-grid">
        <article className="contributor-card contributor-lead">
          <p className="eyebrow">Lead Developer &amp; Project Maintainer</p>
          <h3>Aryan Gupta</h3>
          <p>
            Led the full-stack development and integration of RentNest, spanning application architecture, MySQL database
            integration, rental inquiry and gallery features, security hardening, automated testing, repository
            management, and release engineering.
          </p>
          <p className="contributor-meta">
            <a href="https://github.com/argupta729" target="_blank" rel="noopener noreferrer">
              GitHub · github.com/argupta729
            </a>
          </p>
        </article>
        <article className="contributor-card">
          <p className="eyebrow">Original Team Contributions</p>
          <h3>Early collaborative foundation</h3>
          <p>RentNest began as a collaborative project before its subsequent full-stack development and integration:</p>
          <ul className="contributor-list">
            <li>
              <strong>Divyanshi Tailor</strong> — original team contributor, including navigation, landing page, and
              listing interface contributions.
            </li>
            <li>
              <strong>Garima</strong> — original team contributor, including property workflows, catalogue, dashboard,
              API, and database contributions.
            </li>
          </ul>
        </article>
      </div>
      <Link className="back-link" to="/faq">Read the RentNest FAQs →</Link>
    </section>
  </div>
}
