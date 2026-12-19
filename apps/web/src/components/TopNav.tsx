import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import type { useFavorites } from '@/lib/favorites';
import type { NavGroup, NavItem } from '@/lib/nav';

type Favs = ReturnType<typeof useFavorites>;

/** Is this menu page (or a page under it) open? */
const isOpenPage = (path: string, to: string) => (to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`));

/**
 * The menu across the top (company setting menuPlace = "top"): Home, Favourites and one drop-down per menu group,
 * with the same pages (and stars) as the side menu. Click a group to open it; Escape or a click outside closes it.
 */
export function TopNav({ home, groups, favorites, favs }: { home: NavItem; groups: NavGroup[]; favorites: NavItem[]; favs: Favs }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  useEffect(() => { setOpen(null); }, [pathname]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('mousedown', onClick);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onClick); window.removeEventListener('keydown', onKey); };
  }, []);

  const menus: NavGroup[] = [...(favorites.length ? [{ key: 'favorites', label: 'Favourites', items: favorites } as NavGroup] : []), ...groups];

  return (
    <nav className="topnav-menus" ref={ref} aria-label="Menu">
      <NavLink to={home.to} end className="topnav-link"><Icon name={home.icon} size={16} />{home.label}</NavLink>
      {menus.map((g) => {
        const here = g.items.some((i) => isOpenPage(pathname, i.to));
        const shown = open === g.key;
        return (
          <div key={g.key} className="topnav-group">
            <button type="button" className={`topnav-link${here ? ' active' : ''}${shown ? ' open' : ''}`} aria-haspopup="menu" aria-expanded={shown}
              onClick={() => setOpen(shown ? null : g.key)}>
              {g.key === 'favorites' && <Icon name="Star" size={14} />}{g.label}<Icon name="ChevronDown" size={14} />
            </button>
            {shown && (
              <div className={`topnav-panel${g.items.length > 10 ? ' wide' : ''}`} role="menu" aria-label={g.label}>
                {g.items.map((i) => {
                  const on = favs.isFavorite(i.to);
                  return (
                    <div key={i.to} className="topnav-row">
                      <NavLink to={i.to} end={i.to === '/'} className="topnav-item" role="menuitem">
                        <Icon name={i.icon} size={16} /><span className="nav-label">{i.label}</span>
                        {i.note && <span className="nav-note">{i.note}</span>}
                      </NavLink>
                      <button type="button" className={`nav-star${on ? ' on' : ''}`} onClick={() => favs.toggle(i.to)}
                        title={on ? 'Remove from Favourites' : 'Add to Favourites'} aria-label={`${on ? 'Remove' : 'Add'} ${i.label} ${on ? 'from' : 'to'} Favourites`} aria-pressed={on}>
                        <Icon name="Star" size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
