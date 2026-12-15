import { useAuth } from '../context/AuthContext'

export default function GuestLanding() {
  const { user } = useAuth()

  const links = [
    { href: '/tirupati/website/gallery/', label: 'View Gallery' },
    { href: '/tirupati/website/services/', label: 'Explore Services' },
    { href: '/tirupati/website/contact/', label: 'Contact Us' }
  ]

  return (
    <section className="about-section">
      <div className="about-container">
        <h5>Welcome</h5>
        <h3 style={{ fontWeight: 600, marginBottom: 20 }}>
          Hi {user?.name || 'there'}, thanks for signing in!
        </h3>
        <p>
          Take a look around — browse our gallery of past celebrations, explore what we offer, or reach out to us directly to start planning your event.
        </p>
        <div className="guest-links">
          {links.map((link) => (
            <a key={link.href} className="guest-link-btn" href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
      </div>
    </section>
  )
}
