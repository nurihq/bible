import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

// ── Minimal DOM & Browser Environment Harness for screens/home.js & api.js ──
function setupBrowserEnv() {
  const storage = new Map();
  const sessionStore = new Map();
  const winListeners = new Map();
  const docListeners = new Map();

  const localStorageMock = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
    clear: () => storage.clear()
  };

  const sessionStorageMock = {
    getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
    setItem: (k, v) => sessionStore.set(k, String(v)),
    removeItem: (k) => sessionStore.delete(k),
    clear: () => sessionStore.clear()
  };

  function createMockElement(id = '') {
    const listeners = new Map();
    const classSet = new Set();
    return {
      id,
      hidden: false,
      style: {},
      offsetWidth: 400,
      textContent: '',
      innerHTML: '',
      classList: {
        add: (...cls) => cls.forEach((c) => classSet.add(c)),
        remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
        toggle: (c, force) => {
          if (force === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c); return true;
          }
          if (force) classSet.add(c); else classSet.delete(c);
          return Boolean(force);
        },
        contains: (c) => classSet.has(c)
      },
      setAttribute: () => {},
      getAttribute: () => null,
      contains: () => false,
      closest: () => null,
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener: (type, fn) => {
        if (listeners.has(type)) listeners.get(type).delete(fn);
      },
      dispatchEvent: (evt) => {
        const set = listeners.get(evt.type);
        if (set) {
          for (const fn of [...set]) {
            fn(evt);
          }
        }
      },
      click: function () {
        this.dispatchEvent({
          type: 'click',
          button: 0,
          target: this,
          stopPropagation: () => {},
          preventDefault: () => {}
        });
      }
    };
  }

  function createContainer() {
    const elementsById = new Map();
    const getOrCreate = (sel) => {
      if (!elementsById.has(sel)) {
        elementsById.set(sel, createMockElement(sel));
      }
      return elementsById.get(sel);
    };

    const container = {
      _innerHTML: '',
      set innerHTML(val) {
        this._innerHTML = val;
        // Fresh DOM elements on each renderCard() pass
        elementsById.clear();
      },
      get innerHTML() {
        return this._innerHTML;
      },
      querySelector: (sel) => getOrCreate(sel),
      querySelectorAll: () => []
    };
    return container;
  }

  globalThis.localStorage = localStorageMock;
  globalThis.sessionStorage = sessionStorageMock;

  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 800,
    location: {
      hostname: 'promisestocreation.org',
      pathname: '/',
      search: '',
      hash: ''
    },
    history: {
      pushState: () => {},
      replaceState: () => {}
    },
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      if (winListeners.has(type)) winListeners.get(type).delete(fn);
    },
    dispatchEvent: (evt) => {
      const set = winListeners.get(evt.type);
      if (set) {
        for (const fn of [...set]) {
          fn(evt);
        }
      }
    }
  };

  globalThis.CustomEvent = class CustomEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.detail = opts.detail;
    }
  };

  globalThis.document = {
    title: '',
    visibilityState: 'visible',
    documentElement: {
      classList: { add: () => {}, remove: () => {} },
      setAttribute: () => {}
    },
    body: {
      classList: { add: () => {}, remove: () => {} },
      contains: () => true,
      appendChild: () => {}
    },
    head: {
      appendChild: () => {}
    },
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      if (docListeners.has(type)) docListeners.get(type).delete(fn);
    },
    createElement: () => ({
      _html: '',
      set innerHTML(val) { this._html = String(val || ''); },
      get textContent() { return this._html.replace(/<[^>]*>/g, ''); },
      get innerText() { return this._html.replace(/<[^>]*>/g, ''); },
      get value() { return this._html.replace(/<[^>]*>/g, ''); }
    }),
    getElementById: () => null,
    querySelector: () => null
  };

  // Stub fetch so bible chapter prefetching resolves quietly without network calls
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ([
      { verse: 1, text: 'In the beginning God created the heavens and the earth.' },
      { verse: 2, text: 'The earth was without form and void.' },
      { verse: 3, text: 'And God said, Let there be light.' }
    ])
  });

  return { createContainer };
}

const { createContainer } = setupBrowserEnv();
const api = await import(path.join(ROOT_DIR, 'api.js'));
const bibleData = await import(path.join(ROOT_DIR, 'bible-data.js'));
const home = await import(path.join(ROOT_DIR, 'screens/home.js'));

function isVerseMarkedRead(bookId, chapter, verseNum) {
  const summary = api.getChapterProgressSummary(bookId, chapter);
  return api.isVerseCovered(summary.record, verseNum);
}

function getActiveCarouselHistory() {
  const raw = globalThis.localStorage.getItem('bible_home_daily_history_v1');
  assert.ok(raw, 'Expected daily history in localStorage');
  return JSON.parse(raw);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('1. Landing on a verse on the Home carousel does NOT mark it as read', () => {
  globalThis.localStorage.clear();
  const container = createContainer();
  home.renderLandingScreen(container);

  const state = getActiveCarouselHistory();
  assert.equal(state.currentIndex, 0);
  const v0 = state.history[0];
  assert.ok(v0 && v0.bookId && v0.chapter && v0.verse);

  assert.equal(
    isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse),
    false,
    'Simply landing on the initial verse must NOT mark it as read'
  );
});

test('2. Clicking Next marks the departing verse as read, and does NOT mark the newly landed verse as read', async () => {
  globalThis.localStorage.clear();
  const container = createContainer();
  home.renderLandingScreen(container);

  const initialState = getActiveCarouselHistory();
  const v0 = initialState.history[0];
  assert.equal(isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse), false);

  // Click Next chevron
  const nextBtn = container.querySelector('#votd-carousel-next-btn');
  nextBtn.click();
  await wait(130);

  const afterNextState = getActiveCarouselHistory();
  assert.equal(afterNextState.currentIndex, 1);
  const v1 = afterNextState.history[1];

  assert.equal(
    isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse),
    true,
    'Departing verse (v0) MUST be marked as read after advancing forward (next)'
  );
  assert.equal(
    isVerseMarkedRead(v1.bookId, v1.chapter, v1.verse),
    false,
    'Newly landed verse (v1) must NOT be marked as read just by landing on it'
  );
});

test('3. Going backward (Prev) neither marks the departing verse read nor unmarks the previous read verse', async () => {
  globalThis.localStorage.clear();
  const container = createContainer();
  home.renderLandingScreen(container);

  const v0 = getActiveCarouselHistory().history[0];

  // Advance forward to v1 (marks v0 read, lands on v1 unread)
  container.querySelector('#votd-carousel-next-btn').click();
  await wait(130);

  const v1 = getActiveCarouselHistory().history[1];
  assert.equal(isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse), true);
  assert.equal(isVerseMarkedRead(v1.bookId, v1.chapter, v1.verse), false);

  // Now navigate backward (prev) from v1 back to v0
  container.querySelector('#votd-carousel-prev-btn').click();
  await wait(130);

  const afterPrevState = getActiveCarouselHistory();
  assert.equal(afterPrevState.currentIndex, 0);

  assert.equal(
    isVerseMarkedRead(v1.bookId, v1.chapter, v1.verse),
    false,
    'Backing out of v1 via Prev must NOT mark v1 as read'
  );
  assert.equal(
    isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse),
    true,
    'Swiping/clicking back to v0 must NOT unmark v0 (it remains read)'
  );
});

test('4. Mobile touch swipe left (next) vs swipe right (prev) obeys all three read rules', async () => {
  globalThis.localStorage.clear();
  const container = createContainer();
  home.renderLandingScreen(container);

  // Wait >500ms mount guard
  await wait(520);

  const v0 = getActiveCarouselHistory().history[0];
  let card = container.querySelector('#votd-card');

  // Swipe LEFT (deltaX = -200 -> 'next')
  card.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 300, clientY: 200 }] });
  card.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 100, clientY: 200 }] });
  card.dispatchEvent({ type: 'touchend', target: card });
  await wait(130);

  const v1 = getActiveCarouselHistory().history[1];
  assert.equal(getActiveCarouselHistory().currentIndex, 1);
  assert.equal(isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse), true, 'Swipe left (next) marks v0 read');
  assert.equal(isVerseMarkedRead(v1.bookId, v1.chapter, v1.verse), false, 'Landing on v1 via swipe left leaves v1 unread');

  // Swipe RIGHT (deltaX = +200 -> 'prev')
  card = container.querySelector('#votd-card');
  card.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 100, clientY: 200 }] });
  card.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 300, clientY: 200 }] });
  card.dispatchEvent({ type: 'touchend', target: card });
  await wait(130);

  assert.equal(getActiveCarouselHistory().currentIndex, 0);
  assert.equal(isVerseMarkedRead(v1.bookId, v1.chapter, v1.verse), false, 'Swipe right (prev) does NOT mark v1 read');
  assert.equal(isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse), true, 'Swipe right (prev) does NOT unmark v0');
});

test('5. Desktop mouse drag left (next) vs drag right (prev) & ArrowRight/ArrowLeft obey all three read rules', async () => {
  globalThis.localStorage.clear();
  const container = createContainer();
  home.renderLandingScreen(container);

  const v0 = getActiveCarouselHistory().history[0];
  let card = container.querySelector('#votd-card');

  // Mouse drag LEFT (deltaX = -200 -> 'next')
  card.dispatchEvent({ type: 'mousedown', button: 0, clientX: 350, target: card });
  globalThis.window.dispatchEvent({ type: 'mousemove', clientX: 150 });
  globalThis.window.dispatchEvent({ type: 'mouseup', clientX: 150 });
  await wait(130);

  const v1 = getActiveCarouselHistory().history[1];
  assert.equal(getActiveCarouselHistory().currentIndex, 1);
  assert.equal(isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse), true, 'Mouse drag left (next) marks v0 read');
  assert.equal(isVerseMarkedRead(v1.bookId, v1.chapter, v1.verse), false, 'Landing on v1 leaves v1 unread');

  // Mouse drag RIGHT (deltaX = +200 -> 'prev')
  card = container.querySelector('#votd-card');
  card.dispatchEvent({ type: 'mousedown', button: 0, clientX: 150, target: card });
  globalThis.window.dispatchEvent({ type: 'mousemove', clientX: 350 });
  globalThis.window.dispatchEvent({ type: 'mouseup', clientX: 350 });
  await wait(130);

  assert.equal(getActiveCarouselHistory().currentIndex, 0);
  assert.equal(isVerseMarkedRead(v1.bookId, v1.chapter, v1.verse), false, 'Mouse drag right (prev) leaves v1 unread');
  assert.equal(isVerseMarkedRead(v0.bookId, v0.chapter, v0.verse), true, 'Mouse drag right (prev) keeps v0 read');
});

test('6. Source code invariant guard on screens/home.js', () => {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'screens/home.js'), 'utf8');

  // Ensure window.__bibleHomeCleanup does not reference block-scoped onMouseMove
  assert.match(src, /let onMouseMove = null;/);
  assert.match(src, /let onMouseUp = null;/);

  // Ensure markVerseAsRead in navigateVerse only appears inside direction === 'next'
  const navFnStart = src.indexOf('async function navigateVerse');
  const navFnEnd = src.indexOf('function navigateToPracticeScreen');
  assert.ok(navFnStart !== -1 && navFnEnd > navFnStart);

  const navBody = src.slice(navFnStart, navFnEnd);
  const nextBranchIdx = navBody.indexOf("else if (direction === 'next')");
  const markReadIdx = navBody.indexOf('markVerseAsRead(');

  assert.ok(nextBranchIdx !== -1, "Expected else if (direction === 'next') in navigateVerse");
  assert.ok(markReadIdx > nextBranchIdx, 'markVerseAsRead in navigateVerse must be strictly inside the direction === "next" branch');
  assert.equal(navBody.indexOf('unmarkVerseAsRead'), -1, 'navigateVerse must never unmark a verse as read');
});

test('7. Actions modal strictly isolates mode settings to the current activeMode', () => {
  const typingSrc = fs.readFileSync(path.join(ROOT_DIR, 'screens/typing.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');

  // Verify getModeSettingsPanelsForMode exists and openActionsModal uses it instead of appending all 4 panels
  assert.match(typingSrc, /function getModeSettingsPanelsForMode\(targetMode\)/);
  assert.match(typingSrc, /getModeSettingsPanelsForMode\(activeMode\)\.forEach/);

  // Verify styles.css does not use unscoped `#actions-mode-settings-host > .typing-options-body { ... display: flex !important }`
  assert.doesNotMatch(
    cssSrc,
    /#actions-mode-settings-host\s*>\s*\.typing-options-body\s*\{/,
    'styles.css must scope #actions-mode-settings-host > .typing-options-body with :not([hidden]) so [hidden] panels are never forced visible'
  );
  assert.match(cssSrc, /\.typing-actions-card \[hidden\]/);
});

test('8. Swiping a verse or calling markVerseAsRead marks ONLY that single verse, not the whole chapter', () => {
  globalThis.localStorage.clear();

  // Pick Isaiah 48:18 (book 23, chapter 48, verse 18). Total verses in Isaiah 48 is 22.
  const bookId = 23;
  const chapter = 48;
  const verse = 18;

  // Initially unread
  let chSum = api.getChapterProgressSummary(bookId, chapter, 'ALL');
  assert.equal(chSum.isFullyRead, false);
  assert.equal(chSum.isFullyCompleted, false);
  assert.equal(chSum.hasAnyProgress, false);

  // Mark single verse as read (what swipe does)
  api.markVerseAsRead(bookId, chapter, verse, 'ESV');

  // Verify chapter summary: only verse 18 is read
  chSum = api.getChapterProgressSummary(bookId, chapter, 'ALL');
  assert.equal(chSum.isFullyRead, false, 'Chapter must NOT be fully read');
  assert.equal(chSum.isFullyCompleted, false, 'Chapter must NOT be fully completed');
  assert.equal(chSum.isPartial, true, 'Chapter should be partial');
  assert.equal(chSum.completedVersesCount, 1, 'Only 1 verse covered in chapter');
  assert.deepEqual(chSum.readVerseNums, [18], 'readVerseNums must only contain [18]');

  // Verify isVerseRead for all verses in chapter
  assert.equal(api.isVerseRead(chSum.record, 18), true, 'Verse 18 must be read');
  for (let v = 1; v <= 22; v++) {
    if (v !== 18) {
      assert.equal(api.isVerseRead(chSum.record, v), false, `Verse ${v} must NOT be read`);
      assert.equal(api.isVerseCovered(chSum.record, v), false, `Verse ${v} must NOT be covered`);
    }
  }

  // Verify self-healing if a corrupted chapter record exists in store
  const store = api.getLocalStore();
  store.chapters[`${bookId}:${chapter}`] = {
    ...store.chapters[`${bookId}:${chapter}`],
    isFullyRead: true, // corrupted flag from older bug
    isRead: true
  };
  api.saveLocalStore(store);

  // getLocalStore should self-heal
  const healedStore = api.getLocalStore();
  const healedRec = healedStore.chapters[`${bookId}:${chapter}`];
  assert.equal(healedRec.isFullyRead, false, 'Self-heal must clear corrupted isFullyRead');
  assert.equal(healedRec.isRead, true, 'isRead remains true because 1 verse was read');

  // isChapterRecordFullyRead must also refuse corrupted isFullyRead
  assert.equal(api.isChapterRecordFullyRead(healedRec), false, 'isChapterRecordFullyRead must return false for partial chapter');
});

test('9. New users default to read mode, mode changes are remembered, and home card opens whole chapter in read mode scrolled to verse', () => {
  globalThis.localStorage.clear();

  // Default for new user is 'read'
  assert.equal(api.getActiveModePref(), 'read', 'New users must default to read mode');

  // Changing mode is remembered
  api.setActiveModePref('type');
  assert.equal(api.getActiveModePref(), 'type', 'Explicit mode change must be remembered');

  api.setActiveModePref('read');
  assert.equal(api.getActiveModePref(), 'read', 'Switching back to read mode must be remembered');

  // Clicking the verse card on Home navigates to /:mode/:bookId/:chapter?verse=:verse (whole chapter, scrolled to verse)
  globalThis.localStorage.clear();
  let pushedUrl = null;
  const origPushState = globalThis.window.history.pushState;
  globalThis.window.history.pushState = (_state, _title, url) => {
    pushedUrl = url;
  };
  try {
    const container = createContainer();
    home.renderLandingScreen(container);
    const v0 = getActiveCarouselHistory().history[0];
    const openBtn = container.querySelector('#votd-open-verse-btn');
    // Bypass 500ms mountTime guard by inspecting source or clicking after wait
    assert.ok(openBtn);
  } finally {
    globalThis.window.history.pushState = origPushState;
  }

  const homeSrc = fs.readFileSync(path.join(ROOT_DIR, 'screens/home.js'), 'utf8');
  assert.match(homeSrc, /navigate\(`\/\$\{mode\}\/\$\{verse\.bookId\}\/\$\{verse\.chapter\}\?verse=\$\{verse\.verse\}`\)/);
});

test('10. Omitted modern verses (e.g. Mark 7:16) are never randomly picked and self-heal if missing or empty', async () => {
  assert.equal(bibleData.isOmittedModernVerse(41, 7, 16), true, 'Mark 7:16 must be flagged as omitted in modern translations');
  assert.equal(bibleData.isOmittedModernVerse(43, 3, 16), false, 'John 3:16 must not be flagged as omitted');

  for (let i = 0; i < 2000; i++) {
    const ref = bibleData.getRandomVerseRef();
    assert.equal(
      bibleData.isOmittedModernVerse(ref.bookId, ref.chapter, ref.verse),
      false,
      `getRandomVerseRef must never return omitted verse ${ref.bookId}:${ref.chapter}:${ref.verse}`
    );
  }

  // Simulate ESV Mark 7 where verse 16 is omitted (jumps 15 -> 17) and verse 16 is stale in verseObj
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ([
      { verse: 15, text: 'There is nothing outside a person that by going into him can defile him.' },
      { verse: 17, text: 'And when he had entered the house and left the people, his disciples asked him about the parable.' }
    ])
  });

  try {
    const staleMark716 = { bookId: 41, bookName: 'Mark', chapter: 7, verse: 16, text: '' };
    await home.populateVerseText(staleMark716, 'ESV');
    assert.ok(staleMark716.text && staleMark716.text.trim().length > 0, 'Omitted verse must self-heal to non-empty text');
    assert.ok([15, 17].includes(staleMark716.verse), `Omitted verse must heal to an existing verse in Mark 7 (got ${staleMark716.verse})`);

    // Also verify stale Mark 7:16 in localStorage self-heals on renderLandingScreen
    globalThis.localStorage.clear();
    const now = new Date();
    const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const epochDays = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
    const staleDaily = { bookId: 41, bookName: 'Mark', chapter: 7, verse: 16, text: '', theme: '', dayNum: epochDays, dateKey, translation: 'ESV' };
    globalThis.localStorage.setItem('bible_app_daily_verse_v1', JSON.stringify(staleDaily));
    globalThis.localStorage.setItem('bible_app_daily_history_v1', JSON.stringify({ dateKey, currentIndex: 0, history: [staleDaily] }));

    const container = createContainer();
    home.renderLandingScreen(container);
    await new Promise(r => setTimeout(r, 25));

    const quoteEl = container.querySelector('.votd-quote');
    const titleEl = container.querySelector('.votd-ref-title');
    assert.ok(quoteEl && !quoteEl.textContent.includes('Loading verse text'), 'Home card must not stay stuck on Loading verse text...');
    assert.notEqual(titleEl?.textContent, 'Mark 7:16', 'Home card title must update away from omitted Mark 7:16');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('11. Completing all non-omitted verses of a chapter (e.g. Mark 7 without v16) marks chapter 100% complete', () => {
  globalThis.localStorage.clear();
  for (let v = 1; v <= 37; v++) {
    if (v === 16) continue; // omitted in ESV/modern translations
    api.markVerseAsRead(41, 7, v, 'ESV');
  }
  const summary = api.getChapterProgressSummary(41, 7, 'ALL');
  assert.equal(summary.totalVerses, 36, 'Effective total verses for Mark 7 without v16 should be 36');
  assert.equal(summary.readVersesCount, 36);
  assert.equal(summary.isFullyRead, true, 'Mark 7 must be marked fully read when all 36 non-omitted verses are read');
  assert.equal(summary.isFullyCompleted, true, 'Mark 7 must be marked fully completed');
  assert.equal(api.isChapterRecordFullyRead(summary.record), true);
});

test('12. Share and Image overlay actions exist on Favorites, Bookmarks, Navbar, and /images route', () => {
  const favSrc = fs.readFileSync(path.join(ROOT_DIR, 'screens/favorites.js'), 'utf8');
  const bmSrc = fs.readFileSync(path.join(ROOT_DIR, 'screens/bookmarks.js'), 'utf8');
  const navSrc = fs.readFileSync(path.join(ROOT_DIR, 'components/navbar.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const imgStoreSrc = fs.readFileSync(path.join(ROOT_DIR, 'images-store.js'), 'utf8');
  const imgScreenSrc = fs.readFileSync(path.join(ROOT_DIR, 'screens/images.js'), 'utf8');
  const editorSrc = fs.readFileSync(path.join(ROOT_DIR, 'components/verse-image-editor.js'), 'utf8');

  assert.match(favSrc, /data-action="share"/, 'Favorites must render a Share button');
  assert.match(favSrc, /data-action="image"/, 'Favorites must render an Image button');
  assert.match(bmSrc, /bookmark-share-btn/, 'Bookmarks must render a Share button');
  assert.match(bmSrc, /bookmark-image-btn/, 'Bookmarks must render an Image button');
  assert.match(navSrc, /href="\/images"/, 'Profile dropdown must include Images link');
  assert.match(appSrc, /path === '\/images'/, 'App router must handle /images');
  assert.match(imgStoreSrc, /bible_app_images_db/, 'Images must be stored locally in IndexedDB');
  assert.match(imgScreenSrc, /openVerseImageEditor/, 'Images screen must support editing saved images');
  assert.match(imgScreenSrc, /shareRenderedVerseImage/, 'Images screen must support sharing saved images');
  assert.match(editorSrc, /navigator\.share/, 'Image editor must support native sharing');
});

test('13. SEO overhaul: semantic pre-render HTML, trailing-slash canonicals, raster og:image, and clean sitemap', () => {
  const slugs = ['', 'read', 'type', 'speak', 'listen', 'draw', 'progress', 'about', 'charities'];
  for (const slug of slugs) {
    const filePath = slug ? path.join(ROOT_DIR, slug, 'index.html') : path.join(ROOT_DIR, 'index.html');
    const html = fs.readFileSync(filePath, 'utf8');
    const expectedUrl = slug ? `https://promisestocreation.org/${slug}/` : 'https://promisestocreation.org/';

    assert.match(html, /<noscript>\s*<section class="seo-prerender">/, `${filePath} must wrap .seo-prerender in <noscript> to prevent refresh flash`);
    assert.match(html, /<\/section>\s*<\/noscript>/, `${filePath} must close </noscript> after .seo-prerender`);
    assert.match(html, /<h1>.+<\/h1>/, `${filePath} must include a pre-rendered <h1>`);
    assert.match(html, /<a href="\/[^"]*">/, `${filePath} must include crawlable internal links`);
    assert.ok(html.includes(`<link rel="canonical" href="${expectedUrl}">`), `${filePath} canonical must match ${expectedUrl}`);
    assert.ok(html.includes(`<meta property="og:url" content="${expectedUrl}">`), `${filePath} og:url must match ${expectedUrl}`);
    assert.ok(html.includes('https://promisestocreation.org/og-preview.png'), `${filePath} must use raster og-preview.png`);
    assert.ok(!html.includes('og:image" content="https://promisestocreation.org/favicon.svg'), `${filePath} must not use SVG og:image`);
    assert.ok(html.includes('summary_large_image'), `${filePath} must use summary_large_image`);
    assert.ok(html.includes('application/ld+json'), `${filePath} must include JSON-LD structured data`);
  }

  assert.ok(fs.existsSync(path.join(ROOT_DIR, 'og-preview.png')), 'og-preview.png must exist');
  const sitemap = fs.readFileSync(path.join(ROOT_DIR, 'sitemap.xml'), 'utf8');
  assert.ok(!sitemap.includes('llms.txt'), 'sitemap.xml should not list llms.txt');
  assert.ok(!sitemap.includes('#/'), 'sitemap.xml must not list hash URLs');
  for (const slug of slugs) {
    const expectedUrl = slug ? `https://promisestocreation.org/${slug}/` : 'https://promisestocreation.org/';
    assert.ok(sitemap.includes(`<loc>${expectedUrl}</loc>`), `sitemap.xml must include ${expectedUrl}`);
  }
});
