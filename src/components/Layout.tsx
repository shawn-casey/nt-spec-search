import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import logo from '../assets/nt-logo.png';
import { LEARNING_CENTER_URL } from '../data/specSite';
import { setLang, t, useLang } from '../i18n';
import { logout, onSessionChange, session } from '../lib/specData';
import SpecLogin from './SpecLogin';

// The whole site sits behind the shared password (the Worker checks it again on every /api call).
// Once open, it stays open for the visit. The offline file embeds its table and has nothing to unlock.
let unlocked = import.meta.env.VITE_SPECS_EMBED === '1';

type Lock = 'checking' | 'open' | 'locked';

/** 日本語 | English. Each label is written in its own language, so it reads the same whichever one is on. */
function LangSwitch() {
  const lang = useLang();
  return (
    <div className="lang-switch" role="group" aria-label="Language / 言語">
      <button type="button" lang="ja" aria-pressed={lang === 'ja'} onClick={() => setLang('ja')}>
        日本語
      </button>
      <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
        English
      </button>
    </div>
  );
}

export default function Layout() {
  const { pathname } = useLocation();
  const [lock, setLock] = useState<Lock>(unlocked ? 'open' : 'checking');
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    if (import.meta.env.VITE_SPECS_EMBED === '1') return;
    let live = true;
    const check = () =>
      session().then((s) => {
        if (!live) return;
        setLoggedIn(!!s?.role);
        if (unlocked) return;
        // No API at all (npm run dev, a static preview): nothing to unlock; the pages say what they can.
        const open = !s || s.role !== null;
        if (open) unlocked = true;
        setLock(open ? 'open' : 'locked');
      });
    void check();
    const off = onSessionChange(() => void check());
    return () => {
      live = false;
      off();
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  // The editor pages ask for the editor password themselves.
  const showPage = lock === 'open' || pathname === '/update' || pathname === '/manual-differences';
  // Search and Machines are for everyone; the editor pages sit apart at the end of the bar.
  const nav = [
    { to: '/', label: t('Search', '検索'), end: true },
    { to: '/machines', label: t('Machines', '機種一覧') },
  ];
  const editorNav = [
    { to: '/update', label: t('Update data', 'データ更新') },
    { to: '/how-to-update', label: t('How to update', '更新手順') },
    { to: '/manual-differences', label: t('Manual differences', '取説の相違点') },
  ];
  const tab = (n: { to: string; label: string; end?: boolean }) => (
    <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : undefined)}>
      {n.label}
    </NavLink>
  );

  return (
    <>
      <header className="site-header">
        <div className="wrap head-row">
          <Link to="/" className="brand" aria-label={t('Nakamura-Tome Spec Search home', '中村留 仕様検索 トップ')}>
            <img src={logo} alt="Nakamura-Tome" className="brand-logo" width={196} height={31} />
            <span className="brand-sep" />
            <span className="brand-sub">{t('Spec Search', '仕様検索')}</span>
          </Link>
          <LangSwitch />
          {loggedIn && (
            <button
              type="button"
              className="head-logout"
              onClick={async () => {
                unlocked = false;
                setLoggedIn(false);
                setLock('locked');
                await logout();
              }}
            >
              {t('Log out', 'ログアウト')}
            </button>
          )}
        </div>
      </header>
      <div className="nav-stack">
        <nav className="nav" aria-label={t('Spec Search', '仕様検索')}>
          <div className="wrap nav-inner">
            <div className="nav-group">{nav.map(tab)}</div>
            <div className="nav-group nav-editor" role="group" aria-label={t('For editors', '編集担当向け')}>
              {editorNav.map(tab)}
            </div>
          </div>
        </nav>
      </div>
      <main key={pathname} className="page-enter">
        {showPage ? (
          <Outlet />
        ) : lock === 'locked' ? (
          <div className="wrap page gate">
            <SpecLogin
              onDone={() => {
                unlocked = true;
                setLock('open');
              }}
            />
          </div>
        ) : (
          <div className="wrap page">
            <p className="muted">{t('Loading…', '読み込み中…')}</p>
          </div>
        )}
      </main>
      <footer className="site-footer">
        <div className="wrap foot-row">
          <p>
            {t(
              'Spec Search: the spec tables, NC specifications and installation conditions of the Nakamura-Tome customer manuals, for Nakamura-Tome staff.',
              '仕様検索：中村留のお客様向け取扱説明書の仕様表・NC装置仕様・設置条件を調べる社内向けサイトです。',
            )}
          </p>
          <a href={LEARNING_CENTER_URL} target="_blank" rel="noreferrer">
            {t('Learning Center', 'ラーニングセンター')}
          </a>
        </div>
      </footer>
    </>
  );
}
