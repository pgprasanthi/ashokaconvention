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
onScroll();

const appear = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add('in');
      appear.unobserve(entry.target);
    }
  }
}, { threshold: .14 });
document.querySelectorAll('.rv').forEach(element => appear.observe(element));

const rail = document.getElementById('spaces-rail');
if (rail) {
  const previous = document.getElementById('space-prev');
  const next = document.getElementById('space-next');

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
  addEventListener('resize', updateRail);
  updateRail();
}

const film = document.getElementById('filmv');
if (film) {
  const play = document.getElementById('film-play');
  film.controls = false;
  play.hidden = false;
  play.addEventListener('click', () => {
    film.controls = true;
    play.hidden = true;
    film.focus();
    film.play().catch(() => {});
  });
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) film.pause();
  }, { threshold: .2 }).observe(film);
}

const gallery = document.querySelector('[data-gallery]');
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
