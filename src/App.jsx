import { Route, Routes } from 'react-router-dom';
import PublicLayout from './components/PublicLayout.jsx';
import Home from './pages/Home.jsx';
import Browse from './pages/Browse.jsx';
import MovieDetail from './pages/MovieDetail.jsx';
import NotFound from './pages/NotFound.jsx';
import AdminApp from './admin/AdminApp.jsx';

export default function App() {
  return (
    <Routes>
      {/* Private portal — completely separate tree, guarded by the backend. */}
      <Route path="/admin/*" element={<AdminApp />} />

      {/* Public portal */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<Home />} />
        <Route path="/movies" element={<Browse />} />
        <Route path="/movie/:id" element={<MovieDetail />} />
        <Route path="/year/:year" element={<Browse />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
