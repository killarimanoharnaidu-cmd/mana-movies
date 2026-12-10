import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import Logo from './Logo.jsx';
import SearchBar from './SearchBar.jsx';
import { MenuIcon, CloseIcon } from './icons.jsx';

const YEARS = [2027, 2026, 2025, 2024, 2023, 2022];

export default function PublicLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="site">
      <header className={`site-header${scrolled ? ' is-scrolled' : ''}`}>
        <div className="shell header-inner">
          <Logo />
          <nav className={`site-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
            <NavLink to="/" end className="nav-link">
              Home
            </NavLink>
            <NavLink to="/movies" className="nav-link">
              Telugu Movies
            </NavLink>
            <span className="nav-divider" aria-hidden="true" />
            {YEARS.map((year) => (
              <NavLink key={year} to={`/year/${year}`} className="nav-link nav-year">
                {year}
              </NavLink>
            ))}
          </nav>
          <div className="header-search">
            <SearchBar id="header-search" placeholder="Search Telugu movies…" />
          </div>
          <button
            type="button"
            className="menu-toggle"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </header>

      <main className="site-main">
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="shell footer-inner">
          <div className="footer-brand">
            <Logo />
            <p>
              A curated collection of Telugu cinema across genres, languages and release years. Browse, discover and
              explore the films that define the industry.
            </p>
          </div>
          <div className="footer-col">
            <h4>Collections</h4>
            {YEARS.map((year) => (
              <Link key={year} to={`/year/${year}`}>
                {year} Movies
              </Link>
            ))}
          </div>
          <div className="footer-col">
            <h4>Discover</h4>
            <Link to="/movies">All Telugu Movies</Link>
            <Link to="/movies?sort=year_desc">Newest Releases</Link>
            <Link to="/movies?sort=title">A – Z Titles</Link>
          </div>
        </div>
        <div className="shell footer-base">
          <span>© {new Date().getFullYear()} Mana Movies. All rights reserved.</span>
          <span>Curated Telugu cinema catalogue.</span>
        </div>
      </footer>
    </div>
  );
}
