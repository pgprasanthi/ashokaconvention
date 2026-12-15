document.documentElement.classList.add('js');

const nav = document.getElementById('nav');
const bar = document.getElementById('bar');
const links = document.getElementById('links');
const burger = document.getElementById('burger');
const mobile = matchMedia('(max-width:1120px)');
const motion = matchMedia('(prefers-reduced-motion:reduce)');

function setMenu(open) {
  links.classList.toggle('open', open);
  nav.classList.toggle('menu-open', open);
  burger.setAttribute('aria-expanded', String(open));
  burger.textContent = open ? 'Close' : 'Menu';
}

burger.addEventListener('click', () => setMenu(!links.classList.contains('open')));
mobile.addEventListener('change', () => setMenu(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && links.classList.contains('open')) {
    setMenu(false);
    burger.focus();
  }
});

function onScroll() {
  nav.classList.toggle('solid', nav.classList.contains('subpage-nav') || scrollY > 60);
  const distance = document.documentElement.scrollHeight - innerHeight;
  bar.style.width = (distance > 0 ? scrollY / distance * 100 : 0) + '%';
}
addEventListener('scroll', onScroll, { passive: true });

const appear = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add('in');
      appear.unobserve(entry.target);
    }
  }
}, { threshold: .14 });

// Everything below that only applies to the content *inside* <main> is
// wrapped so it can run again after a client-side page swap (see "Single-
// URL navigation" at the bottom) - a freshly swapped-in <main> has its own
// new gallery/film/rail/reveal elements that need their own listeners,
// same as a real page load would set up once. mainController aborts the
// PREVIOUS page's window-level listeners (resize) and observers (the film
// pause-on-scroll-away one) before attaching this page's - those don't
// belong to any element this page swap removes, so unlike the rail/gallery
// listeners below (which vanish along with their now-detached elements),
// they'd otherwise pile up by one extra, permanently-live listener every
// time a visitor navigates back to a page that has a rail or a film.
let mainController = null;
function initMainBehaviors(main) {
  mainController?.abort();
  mainController = new AbortController();
  const { signal } = mainController;

  main.querySelectorAll('.rv').forEach(element => appear.observe(element));

  const rail = main.querySelector('#spaces-rail');
  if (rail) {
    const previous = main.querySelector('#space-prev');
    const next = main.querySelector('#space-next');

    function updateRail() {
      previous.disabled = rail.scrollLeft <= 1;
      next.disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2;
    }
    function moveRail(direction) {
      const [first, second] = rail.children;
      rail.scrollBy({
        left: direction * (second.offsetLeft - first.offsetLeft),
        behavior: motion.matches ? 'instant' : 'smooth',
      });
    }
    previous.addEventListener('click', () => moveRail(-1));
    next.addEventListener('click', () => moveRail(1));
    rail.addEventListener('scroll', updateRail, { passive: true });
    addEventListener('resize', updateRail, { signal });
    updateRail();
  }

  const film = main.querySelector('#filmv');
  if (film) {
    const play = main.querySelector('#film-play');
    film.controls = false;
    play.hidden = false;
    play.addEventListener('click', () => {
      film.controls = true;
      play.hidden = true;
      film.focus();
      film.play().catch(() => {});
    });
    const filmObserver = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) film.pause();
    }, { threshold: .2 });
    filmObserver.observe(film);
    signal.addEventListener('abort', () => filmObserver.disconnect());
  }

  const gallery = main.querySelector('[data-gallery]');
  if (gallery) {
    const filters = gallery.querySelector('.filter-bar');
    const photos = [...gallery.querySelectorAll('a[data-categories]')];
    const dialog = gallery.querySelector('dialog');
    const countLabel = gallery.querySelector('[data-gallery-count]');
    filters.hidden = false;

    filters.addEventListener('click', event => {
      const filter = event.target.closest('button[data-filter]');
      if (!filter) return;
      filters.querySelectorAll('button').forEach(button => {
        button.setAttribute('aria-pressed', String(button === filter));
      });
      const category = filter.dataset.filter;
      let count = 0;
      for (const photo of photos) {
        photo.hidden = category !== 'all' && !photo.dataset.categories.split(' ').includes(category);
        if (!photo.hidden) count++;
      }
      countLabel.textContent = count + (count === 1 ? ' view' : ' views');
    });

    gallery.querySelector('.gal').addEventListener('click', event => {
      const link = event.target.closest('a[data-categories]');
      if (!link || !dialog.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const photo = dialog.querySelector('img');
      photo.src = link.href;
      photo.alt = link.querySelector('img').alt;
      dialog.querySelector('.lightbox-caption').textContent = link.dataset.caption;
      dialog.showModal();
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
  }
}

onScroll();
initMainBehaviors(document.getElementById('main'));

// --- Single-URL navigation ---
// The address bar always stays on whatever URL the visitor actually loaded
// (almost always "/") - clicking any of these pages' own nav/footer/inline
// links fetches that page's markup in the background and swaps just the
// <main> content and the <title>, the same way the old single-page app
// worked, rather than doing a real navigation to a different URL. A direct
// visit/bookmark/refresh to e.g. /contact/ still works and shows /contact/
// (it's a real, separate file) - this only changes what happens when
// clicking a link *from* a page that's already loaded.
const PAGE_PATHS = ['/', '/services/', '/gallery/', '/feedback/', '/partners/', '/contact/'];

async function swapToPage(path) {
  let doc;
  try {
    const res = await fetch(path);
    if (!res.ok) { location.href = path; return; }
    doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  } catch {
    location.href = path; // offline/network failure - fall back to a real navigation
    return;
  }

  const newMain = doc.getElementById('main');
  const main = document.getElementById('main');
  if (!newMain || !main) { location.href = path; return; }

  document.title = doc.title;
  main.innerHTML = newMain.innerHTML;

  links.querySelectorAll('a').forEach(a => {
    const isCurrent = new URL(a.href, location.href).pathname === path;
    if (isCurrent) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  // Every subpage's own nav starts permanently "solid" (no hero to be
  // transparent over) - Home's doesn't, so this has to be set to match
  // whichever page is now actually showing, not whichever loaded first.
  nav.classList.toggle('subpage-nav', path !== '/');
  onScroll();
  scrollTo({ top: 0, behavior: 'instant' });

  initMainBehaviors(main);
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const a = event.target.closest('a');
  if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !PAGE_PATHS.includes(url.pathname)) return;
  event.preventDefault();
  setMenu(false);
  swapToPage(url.pathname);
});

// --- Staff sign-in ---
// Same backend endpoints and role -> menu-item mapping as the admin app
// (src/context/AuthContext.jsx + src/components/Header.jsx), so signing in
// here and signing in at /app/ behave identically - this just lets it
// happen without leaving the current page first. No build step touches
// this file (it's served from public/ as-is), so it can't read the Vite
// env var the React app uses for the Google client ID - it asks the
// backend for the one real value instead (GET /api/auth/config), rather
// than hardcoding a second copy here that could drift out of sync with it.
// This lives in <nav>, which page swaps above never touch, so sign-in
// state naturally survives switching between pages without re-checking.
const accountSlot = document.getElementById('account-slot');
if (accountSlot) {
  const API_BASE = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
    ? 'http://localhost:8787' : '';

  function roleMenuItems(role) {
    return [
      ...(role === 'guest' ? [{ id: 'welcome', label: 'Welcome' }] : []),
      { id: 'bookings', label: 'Calendar' },
      ...(role === 'admin' || role === 'staff' ? [{ id: 'leads', label: 'Leads' }] : []),
      ...(role === 'admin' || role === 'staff' ? [{ id: 'broadcast', label: 'Broadcast' }] : []),
      ...(role === 'admin' || role === 'staff' ? [{ id: 'payments', label: 'Payments' }] : []),
      ...(role === 'staff' ? [{ id: 'staff', label: 'Staff' }] : []),
      ...(role === 'admin' ? [{ id: 'admin', label: 'Admin' }] : []),
      ...(role === 'admin' ? [{ id: 'reports', label: 'Reports' }] : []),
      ...(role === 'admin' ? [{ id: 'whatsapp-settings', label: 'WhatsApp Settings' }] : [])
    ];
  }

  // accountSlot starts as the static markup's own pill-styled placeholder
  // ("Log in") - once JS takes over, it becomes a bare wrapper so its own
  // border/padding don't nest around whatever renders inside it (Google's
  // button, or the dropdown trigger below, are themselves already styled).
  accountSlot.className = '';

  function renderSignedOut() {
    accountSlot.innerHTML = '';
    const container = document.createElement('div');
    container.id = 'g_id_signin_static';
    accountSlot.appendChild(container);
    renderGoogleButton(container);
  }

  function renderSignedIn(user) {
    accountSlot.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'account-menu';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'pill line account-trigger';
    trigger.setAttribute('aria-expanded', 'false');
    trigger.textContent = (user.name || user.email) + ' ▾';

    const panel = document.createElement('div');
    panel.className = 'account-panel';
    for (const item of roleMenuItems(user.role)) {
      const a = document.createElement('a');
      a.href = '/app/#' + item.id;
      a.textContent = item.label;
      panel.appendChild(a);
    }
    const signOut = document.createElement('button');
    signOut.type = 'button';
    signOut.className = 'account-signout';
    signOut.textContent = 'Sign out';
    signOut.addEventListener('click', async () => {
      await fetch(API_BASE + '/api/auth/logout', { method: 'POST', credentials: 'include' });
      renderSignedOut();
    });
    panel.appendChild(signOut);

    function setOpen(open) {
      panel.classList.toggle('open', open);
      trigger.setAttribute('aria-expanded', String(open));
    }
    trigger.addEventListener('click', () => setOpen(!panel.classList.contains('open')));
    document.addEventListener('click', (event) => {
      if (!wrap.contains(event.target)) setOpen(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { setOpen(false); trigger.focus(); }
    });

    wrap.appendChild(trigger);
    wrap.appendChild(panel);
    accountSlot.appendChild(wrap);
  }

  function renderGoogleButton(container) {
    fetch(API_BASE + '/api/auth/config')
      .then(res => res.json())
      .then(({ googleClientId }) => {
        if (!googleClientId) return;
        (function waitForGsi() {
          if (!window.google?.accounts?.id) { setTimeout(waitForGsi, 100); return; }
          window.google.accounts.id.initialize({
            client_id: googleClientId,
            callback: async ({ credential }) => {
              const res = await fetch(API_BASE + '/api/auth/google', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ credential })
              });
              if (res.ok) renderSignedIn(await res.json());
            }
          });
          window.google.accounts.id.renderButton(container, {
            type: 'standard', theme: 'outline', shape: 'pill', size: 'medium', text: 'signin'
          });
        })();
      })
      .catch(() => {});
  }

  fetch(API_BASE + '/api/auth/me', { credentials: 'include' })
    .then(res => res.ok ? res.json() : null)
    .then(user => user ? renderSignedIn(user) : renderSignedOut())
    .catch(() => renderSignedOut());
}
