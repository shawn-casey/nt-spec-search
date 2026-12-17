import type { ReactNode } from 'react';
import { HashRouter, MemoryRouter, Route, Routes, useSearchParams } from 'react-router-dom';
import Layout from './components/Layout';
import { t, useLang } from './i18n';
import HowToUpdate from './pages/HowToUpdate';
import ManualDiffs from './pages/ManualDiffs';
import Machines, { MachinePage } from './pages/Machines';
import SpecAdmin from './pages/SpecAdmin';
import SpecSearch from './pages/SpecSearch';

// Hash routing so the built site works from any static host or as one offline file (file://).
// Some previews (chat file viewers, mail and Teams previews) load the page with no real address
// (about:srcdoc), where hash routing can't build URLs; there it falls back to in-memory navigation.
function addressUsable(): boolean {
  try {
    const { origin, href } = window.location;
    new URL('/', origin !== 'null' ? origin : href);
    return true;
  } catch {
    return false;
  }
}

function Router({ children }: { children: ReactNode }) {
  return addressUsable() ? <HashRouter>{children}</HashRouter> : <MemoryRouter>{children}</MemoryRouter>;
}

function SearchPage() {
  // With a question on screen the answer is the page's heading; the title only stays for screen readers.
  const [params] = useSearchParams();
  const asked = !!params.get('q');
  return (
    <div className="wrap page search-page">
      <div className={asked ? 'visually-hidden' : 'page-head page-head-search'}>
        <h1>{t('Spec search', '仕様検索')}</h1>
      </div>
      <SpecSearch />
    </div>
  );
}

export default function App() {
  // Keyed by language: switching remounts every page so all text is read again.
  // The address (hash) stays, so you stay on the same page.
  const lang = useLang();
  return (
    <Router>
      <Routes key={lang}>
        <Route element={<Layout />}>
          <Route path="/" element={<SearchPage />} />
          <Route path="/machines" element={<Machines />} />
          <Route path="/machines/:name" element={<MachinePage />} />
          <Route path="/update" element={<SpecAdmin />} />
          <Route path="/how-to-update" element={<HowToUpdate />} />
          <Route path="/manual-differences" element={<ManualDiffs />} />
          <Route path="*" element={<SearchPage />} />
        </Route>
      </Routes>
    </Router>
  );
}
