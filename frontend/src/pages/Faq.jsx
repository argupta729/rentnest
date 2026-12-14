import { Link } from 'react-router-dom'

const sections = [
  ['Tenants', 'tenants', [
    ['How do I search for a property?', <>Open <Link to="/properties">Find a home</Link> and filter by city, rent, bedrooms, property type, or furnishing.</>],
    ['How do I save a property?', 'Sign in as a tenant and choose Save home on a listing. Your shortlist appears in Saved homes.'],
    ['How do rental inquiries work?', 'Open a published home as a tenant and send an inquiry from its details. An owner can reply from their inquiry inbox.'],
    ['Where can I see an owner’s reply?', <>Open <Link to="/dashboard/inquiries">Inquiry history</Link> to see the original message and any reply.</>],
    ['Does RentNest process rental payments?', 'No. RentNest lets you browse listings and contact owners. Payments are outside the platform.'],
  ]],
  ['Property owners', 'owners', [
    ['How do I list a property?', <>Create an owner account and open <Link to="/dashboard/listings/new">List a home</Link>. Enter the listing details and choose whether to publish.</>],
    ['How do I manage property photos?', 'Add up to eight JPEG, PNG, or WebP photos in the listing editor. Choose a cover, move photos up or down, or remove them before saving.'],
    ['How do I edit or unpublish my listing?', 'Open My listings. Choose Edit for listing details or Unpublish to take it out of the public catalogue.'],
    ['How do I respond to rental inquiries?', 'Open Inquiry inbox in the owner dashboard, type your reply under the tenant’s message, and send it.'],
  ]],
  ['Account and support', 'support', [
    ['How do I create an account?', <>Open <Link to="/register">Create account</Link> and select tenant or owner.</>],
    ['What can each account type do?', 'Tenants can save listings and send inquiries. Owners can manage their own listings and reply to inquiries about them.'],
    ['How do I contact support?', <>Send a message using the <Link to="/contact">Contact Us form</Link>. You’ll see confirmation once RentNest stores it.</>],
    ['How is my information handled?', 'Passwords are stored as hashes. Inquiries are available to their tenant and listing owner. Support messages are restricted to operators. Avoid including sensitive details in messages.'],
  ]],
]

export default function Faq() {
  return <div className="shell page-section public-page faq-page">
    <p className="eyebrow">RentNest support</p><h1>Frequently asked questions</h1>
    <nav className="public-actions faq-jump" aria-label="FAQ topics">
      {sections.map(([title, id]) => <a key={id} href={`#${id}`}>{title}</a>)}
    </nav>
    {sections.map(([title, id, items]) => <section className="faq-band" id={id} key={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <div>{items.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
    </section>)}
    <div className="public-band"><h2>Still have a question?</h2><Link className="button button-primary" to="/contact">Contact support</Link></div>
  </div>
}
