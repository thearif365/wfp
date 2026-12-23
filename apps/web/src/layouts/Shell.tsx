import { ROLE_LABELS } from '@wfp/shared';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { SitePicker } from '@/components/SitePicker';
import { TodayTag } from '@/components/TodayTag';
import { NotificationBell } from '@/components/NotificationBell';
import { OfflineKeeper } from '@/components/OfflineKeeper';
import { CreateMenu } from '@/components/CreateMenu';
import { GlobalSearch } from '@/components/GlobalSearch';
import { TopNav } from '@/components/TopNav';
import { Icon } from '@/components/Icon';
import { Avatar, Segmented } from '@/components/ui';
import { BrandMark, PrintFooter } from '@/components/BrandMark';
import { useBrand } from '@/lib/brand';
import { useAuth } from '@/lib/auth';
import { favoriteItems, useFavorites } from '@/lib/favorites';
import { allNavItems, buildNav, itemIn, navIn, type NavItem } from '@/lib/nav';
import { useLanguage, useUrduAllowed, type Language } from '@/lib/language';
import { SHELL_WORDS, type ShellWords } from '@/lib/words';
import { demoShown } from '@/lib/demo';

const COLLAPSED_KEY = 'wfp.navCollapsed';
const readCollapsed = (): string[] => { try { return JSON.parse(window.localStorage?.getItem(COLLAPSED_KEY) ?? '[]'); } catch { return []; } };

type Favs = ReturnType<typeof useFavorites>;

/** A menu line with a star to add it to (or take it off) Favourites. In Favourites it can be dragged to reorder. */
function Item({ item, favs, drag, w }: { item: NavItem; favs?: Favs; drag?: { dragging: string | null; setDragging: (to: string | null) => void }; w: ShellWords }) {
  const on = favs?.isFavorite(item.to) ?? false;
  return (
    <div className={`nav-row${item.note ? ' later' : ''}${drag?.dragging === item.to ? ' dragging' : ''}`}
      draggable={!!drag}
      onDragStart={drag ? (e) => { e.dataTransfer.effectAllowed = 'move'; drag.setDragging(item.to); } : undefined}
      onDragOver={drag ? (e) => { if (drag.dragging) { e.preventDefault(); if (drag.dragging !== item.to) favs!.move(drag.dragging, item.to); } } : undefined}
      onDragEnd={drag ? () => drag.setDragging(null) : undefined}>
      <NavLink to={item.to} end={item.to === '/'} className="nav-item" draggable={false}>
        <Icon name={item.icon} />
        <span className="nav-label">{item.label}</span>
        {item.note && <span className="nav-note">{item.note}</span>}
      </NavLink>
      {favs && (
        <button type="button" className={`nav-star${on ? ' on' : ''}`} onClick={() => favs.toggle(item.to)}
          title={on ? w.removeFavourite : w.addFavourite} aria-label={on ? w.removePage(item.label) : w.addPage(item.label)} aria-pressed={on}>
          <Icon name="Star" size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * The frame: a side menu with the company's logo, grouped, collapsible sections and the user menu at the bottom;
 * a top bar with the search, today's date and the working site. On phones the menu slides in.
 */
export function Shell() {
  const { me, logout } = useAuth();
  const [lang, setLang] = useLanguage(), w = SHELL_WORDS[lang], ur = lang === 'ur';
  const urdu = useUrduAllowed();
  /** The menu, the user menu and the top bar speak the language of this device; right to left in Urdu. */
  const say = { lang, dir: ur ? 'rtl' : undefined } as const;
  const brand = useBrand();
  const navigate = useNavigate();
  const location = useLocation();
  /** Phone back arrow: the page you came from, or Home when the app was opened straight on this page. */
  const goBack = () => { if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1); else navigate('/'); };
  const [collapsed, setCollapsed] = useState<string[]>(readCollapsed);
  const [sidebarOpen, setSidebarOpen] = useState(false); // phones
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const topMenuRef = useRef<HTMLDivElement>(null);
  const favs = useFavorites();
  const [dragging, setDragging] = useState<string | null>(null);

  useEffect(() => { setSidebarOpen(false); setMenuOpen(false); }, [location.pathname]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => { const t = e.target as Node; if (!menuRef.current?.contains(t) && !topMenuRef.current?.contains(t)) setMenuOpen(false); };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  if (!me) return null;
  const { home, groups } = navIn(lang, buildNav(me));
  // Company setting: the menu across the top on a computer (phones keep the slide-in side menu).
  const top = me.role !== 'platform_owner' && me.settings?.menuPlace === 'top';
  const favorites = favoriteItems(favs.paths, allNavItems(me)).map((i) => (i.to === '/' ? home : itemIn(lang, i)));
  const favShut = collapsed.includes('favorites');
  const toggleGroup = (key: string) => {
    const next = collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key];
    setCollapsed(next);
    try { window.localStorage?.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const role = me.role === 'platform_owner' || !ur ? ROLE_LABELS[me.role] : me.role === 'company_owner' ? w.owner : w.user;
  const userItems = (down: boolean) => (
    <div className={`popover${down ? ' down' : ''}`} {...say}>
      <div className="popover-head">
        <span className="muted small">{role}</span>
        <span className="small" dir="ltr">{me.user.loginId}</span>
      </div>
      {me.role !== 'platform_owner' && urdu && <div className="popover-lang"><Segmented<Language> label={w.language} value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} /></div>}
      <button type="button" className="popover-item" onClick={() => navigate('/profile')}><Icon name="UserRound" size={16} />{w.profile}</button>
      {me.company && me.role !== 'platform_owner' && <button type="button" className="popover-item" onClick={() => navigate('/notifications')}><Icon name="Bell" size={16} />{w.notifications}</button>}
      <button type="button" className="popover-item" onClick={() => navigate('/help')}><Icon name="CircleHelp" size={16} />{w.manual}</button>
      <button type="button" className="popover-item" onClick={logout}><Icon name="LogOut" size={16} />{w.signOut}</button>
    </div>
  );

  return (
    <div className={`shell${sidebarOpen ? ' nav-open' : ''}${top ? ' top-menu' : ''}`}>
      <PrintFooter />
      <aside className="sidebar">
        <div className="brand">
          <BrandMark />
          <span className="brand-text">
            <span className="brand-name">{me.company?.name ?? brand.name}</span>
            {me.company && <span className="brand-sub">{brand.name}</span>}
          </span>
        </div>

        <CreateMenu />

        <nav className="nav" {...say}>
          <Item item={home} w={w} />
          {favorites.length > 0 && (
            <div className="nav-group nav-favorites">
              <button type="button" className="nav-group-head" onClick={() => toggleGroup('favorites')} aria-expanded={!favShut}>
                <span>{w.favourites}</span>
                <Icon name={favShut ? 'ChevronRight' : 'ChevronDown'} size={14} />
              </button>
              {!favShut && favorites.map((i) => <Item key={i.to} item={i} favs={favs} drag={{ dragging, setDragging }} w={w} />)}
            </div>
          )}
          {groups.map((g) => {
            const shut = collapsed.includes(g.key);
            return (
              <div key={g.key} className="nav-group">
                <button type="button" className="nav-group-head" onClick={() => toggleGroup(g.key)} aria-expanded={!shut}>
                  <span>{g.label}</span>
                  <Icon name={shut ? (ur ? 'ChevronLeft' : 'ChevronRight') : 'ChevronDown'} size={14} />
                </button>
                {!shut && g.items.map((i) => <Item key={i.to} item={i} favs={favs} w={w} />)}
              </div>
            );
          })}
        </nav>

        <div className="user-menu" ref={menuRef}>
          {menuOpen && userItems(false)}
          <button type="button" className={`user-button${menuOpen ? ' active' : ''}`} onClick={() => setMenuOpen((o) => !o)}>
            <Avatar name={me.user.name} />
            <span className="user-text" {...say}><span className="user-name">{me.user.name}</span><span className="user-role">{role}</span></span>
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setSidebarOpen(false)} />

      <div className="main">
        {top && (
          <header className="topnav">
            <div className="brand">
              <BrandMark />
              <span className="brand-text">
                <span className="brand-name">{me.company?.name ?? brand.name}</span>
                {me.company && <span className="brand-sub">{brand.name}</span>}
              </span>
            </div>
            <TopNav home={home} groups={groups} favorites={favorites} favs={favs} />
            <div className="topnav-end">
              <CreateMenu />
              <div className="user-menu" ref={topMenuRef}>
                {menuOpen && userItems(true)}
                <button type="button" className={`user-button${menuOpen ? ' active' : ''}`} onClick={() => setMenuOpen((o) => !o)} aria-label={`${me.user.name}: profile and sign out`} title={me.user.name}>
                  <Avatar name={me.user.name} />
                </button>
              </div>
            </div>
          </header>
        )}
        <header className="topbar">
          {location.pathname !== '/' && (
            <button type="button" className="icon-btn mobile-only" onClick={goBack} aria-label={w.back} title={w.back}><Icon name="ArrowLeft" /></button>
          )}
          <button type="button" className="icon-btn mobile-only" onClick={() => setSidebarOpen(true)} aria-label={w.openMenu}><Icon name="Menu" /></button>
          <GlobalSearch />
          <TodayTag lang={lang} />
          <SitePicker w={w} />
          <NotificationBell />
          <OfflineKeeper />
        </header>
        {demoShown(me) && <div className="demo-strip no-print" role="note"><Icon name="FlaskConical" size={16} /><span>{w.demo}</span></div>}
        <main className="page">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
