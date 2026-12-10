import { Link } from 'react-router-dom';

export default function Logo({ to = '/', compact = false }) {
  return (
    <Link to={to} className="brand" aria-label="Mana Movies home">
      <span className="brand-mark">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="rgba(255,255,255,0.85)" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="2" fill="#fff" />
          <circle cx="12" cy="5.4" r="1.5" fill="#fff" />
          <circle cx="12" cy="18.6" r="1.5" fill="#fff" />
          <circle cx="5.4" cy="12" r="1.5" fill="#fff" />
          <circle cx="18.6" cy="12" r="1.5" fill="#fff" />
        </svg>
      </span>
      <span className="brand-text">
        <span className="brand-name">
          Mana <span>Movies</span>
        </span>
        {!compact && <span className="brand-sub">Telugu Cinema Collection</span>}
      </span>
    </Link>
  );
}
