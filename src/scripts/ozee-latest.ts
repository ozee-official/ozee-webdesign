// Fills the "Latest Release" block with the newest release from the Ozee HQ
// marketing platform. The static markup is the fallback: nothing changes when
// the feed is unreachable, empty, or has no release the site does not know yet.

const FEED_URL = 'https://marketing.ozeemusic.com/webspace/feed.php';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PLATFORMS: Record<string, string> = {
  spotify: 'Spotify',
  apple: 'Apple Music',
  youtube: 'YouTube',
  soundcloud: 'SoundCloud',
  beatport: 'Beatport',
  amazon: 'Amazon Music',
  deezer: 'Deezer',
  tidal: 'TIDAL',
};

type Target = { key?: string; url?: string };
type FeedRelease = {
  art?: string;
  status?: string;
  datum?: string;
  titel?: string;
  artists?: string;
  label?: string;
  cover?: string;
  link?: string;
  ziele?: Target[];
};

const https = (url?: string) => (/^https:\/\//i.test(url ?? '') ? (url as string) : '');
const normalize = (s = '') =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function formatDate(iso = '') {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${+d} ${MONTHS[+m - 1] ?? ''} ${y}` : iso;
}

// "Ozee, Zack Torrez & Robbie Hutton" -> "Zack Torrez & Robbie Hutton"
function collaborators(artists = '') {
  const sep = '(?:,|&|\\bx\\b)';
  const rest = artists
    .replace(new RegExp(`^\\s*ozee\\s*${sep}\\s*`, 'i'), '')
    .replace(new RegExp(`\\s*${sep}\\s*ozee\\s*$`, 'i'), '')
    .replace(new RegExp(`\\s*${sep}\\s*ozee\\s*(?=${sep})`, 'i'), '');
  return /^\s*ozee\s*$/i.test(rest) ? '' : rest.trim();
}

function pickNewest(releases: FeedRelease[]) {
  const own = releases.filter((r) => r.art === 'eigen' && r.titel);
  const upcoming = own
    .filter((r) => r.status === 'bald')
    .sort((a, b) => (a.datum ?? '').localeCompare(b.datum ?? ''))[0];
  const released = own
    .filter((r) => r.status !== 'bald')
    .sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? ''))[0];
  return upcoming ?? released;
}

function setLink(a: HTMLAnchorElement | null, url: string, label?: string) {
  if (!a) return;
  a.hidden = !url;
  if (!url) return;
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (label) a.textContent = label;
}

function render(root: HTMLElement, r: FeedRelease) {
  const $ = <T extends HTMLElement>(key: string) => root.querySelector<T>(`[data-ozw="${key}"]`);
  const upcoming = r.status === 'bald';
  const cover = https(r.cover);
  const link = https(r.link);

  const img = $<HTMLImageElement>('cover');
  if (img) {
    img.src = cover;
    img.alt = `${r.titel} cover artwork`;
  }
  const coverLink = $<HTMLAnchorElement>('coverlink');
  if (coverLink) {
    if (link) setLink(coverLink, link);
    else coverLink.removeAttribute('href');
  }

  const eyebrow = $('eyebrow');
  if (eyebrow && upcoming) eyebrow.textContent = `Out ${formatDate(r.datum)}`;
  const title = $('title');
  if (title) title.textContent = r.titel ?? '';

  const row = (key: string, value: string) => {
    const el = $(`row-${key}`);
    const dd = el?.querySelector('dd');
    if (!el || !dd) return;
    el.hidden = !value;
    dd.textContent = value;
  };
  row('label', r.label ?? '');
  row('with', collaborators(r.artists));
  row('year', (r.datum ?? '').slice(0, 4));

  const tagline = $('tagline');
  if (tagline) tagline.hidden = true;

  const presave = (r.ziele ?? []).find((z) => z.key === 'presave');
  const primaryUrl = upcoming ? https(presave?.url) || link : link;
  setLink($<HTMLAnchorElement>('primary'), primaryUrl, upcoming ? 'Pre-save' : 'Listen now');
  const other = upcoming
    ? undefined
    : (r.ziele ?? []).find((z) => z.key !== 'presave' && https(z.url) && https(z.url) !== primaryUrl);
  setLink(
    $<HTMLAnchorElement>('secondary'),
    other ? https(other.url) : '',
    other ? (PLATFORMS[other.key ?? ''] ?? other.key) : undefined
  );

  const count = $('count');
  if (count && upcoming && r.datum) {
    count.hidden = false;
    const target = new Date(`${r.datum}T00:00:00`).getTime();
    const tick = () => {
      const s = Math.max(0, Math.floor((target - Date.now()) / 1000));
      const set = (key: string, n: number) => {
        const el = $(key);
        if (el) el.textContent = String(n);
      };
      set('days', Math.floor(s / 86400));
      set('hours', Math.floor((s % 86400) / 3600));
      set('minutes', Math.floor((s % 3600) / 60));
      if (s > 0) window.setTimeout(tick, 30000);
    };
    tick();
  }
}

export async function initLatestRelease() {
  const root = document.querySelector<HTMLElement>('[data-ozee="neuester"]');
  if (!root) return;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(FEED_URL, { credentials: 'omit', signal: controller.signal });
    if (!res.ok) return;
    const feed = (await res.json()) as { releases?: FeedRelease[] };
    const newest = pickNewest(feed.releases ?? []);
    if (!newest || !https(newest.cover)) return;

    const known = new Set((JSON.parse(root.dataset.known ?? '[]') as string[]).map(normalize));
    const staticLatest = normalize(root.dataset.latest);
    const staticYear = Number(root.dataset.year ?? 0);
    const title = normalize(newest.titel);
    if (title === staticLatest) return;
    const isNew = newest.status === 'bald' || (!known.has(title) && Number((newest.datum ?? '').slice(0, 4)) >= staticYear);
    if (isNew) render(root, newest);
  } catch (error) {
    console.warn('Ozee HQ: feed not available', error);
  } finally {
    window.clearTimeout(timer);
  }
}
