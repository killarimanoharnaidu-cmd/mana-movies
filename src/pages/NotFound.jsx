import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="shell section">
      <div className="empty-state">
        <h3>Page not found</h3>
        <p>The page you are looking for does not exist.</p>
        <Link to="/" className="btn btn-primary">
          Back to home
        </Link>
      </div>
    </div>
  );
}
