import {
  getAllVerseImages,
  deleteVerseImage
} from '../images-store.js?v=20261206_v4';
import {
  openVerseImageEditor,
  shareRenderedVerseImage
} from '../components/verse-image-editor.js?v=20261206_v4';
import { trackEvent } from '../analytics.js?v=20261206_v4';
import { navigate } from '../router.js?v=20261206_v4';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  } catch (e) {
    return '';
  }
}

export function renderImagesScreen(container) {
  let images = [];
  let searchQuery = '';
  let activeObjUrls = [];

  function revokeObjUrls() {
    for (const u of activeObjUrls) {
      try { URL.revokeObjectURL(u); } catch (e) {}
    }
    activeObjUrls = [];
  }

  async function loadAndRender() {
    images = await getAllVerseImages();
    render();
  }

  function render() {
    revokeObjUrls();
    const filtered = images.filter(item => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return (item.verseRef || '').toLowerCase().includes(q)
        || (item.verseText || '').toLowerCase().includes(q)
        || (item.translation || '').toLowerCase().includes(q);
    });

    container.innerHTML = `
      <div class="favorites-screen-container images-screen-container">
        <div class="favorites-header">
          <div class="favorites-header-main">
            <h1 class="favorites-title">🖼️ Verse Images</h1>
            <p class="favorites-subtitle">
              Saved scripture photo overlays stored privately on your device. Edit text placement, font, or share anytime.
            </p>
          </div>

          <div class="favorites-header-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="images-go-favorites-btn">
              ❤️ Favorites
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="images-go-bookmarks-btn">
              🔖 Bookmarks
            </button>
          </div>
        </div>

        <div class="images-local-disclaimer" role="note">
          <span class="images-local-disclaimer-icon">📱</span>
          <span>
            <strong>Stored on this device only:</strong> Verse images are saved locally in your browser and are not synced to the cloud. Clearing site data or switching devices will not carry them over.
          </span>
        </div>

        ${images.length > 0 ? `
          <div class="favorites-toolbar">
            <div class="favorites-search-box">
              <span class="favorites-search-icon">🔍</span>
              <input
                type="text"
                id="images-search-input"
                class="favorites-search-input"
                placeholder="Search saved verse images..."
                value="${escapeHtml(searchQuery)}"
                aria-label="Search verse images"
              />
              ${searchQuery ? `<button type="button" class="favorites-search-clear-btn" id="images-search-clear">✕</button>` : ''}
            </div>
          </div>
        ` : ''}

        ${filtered.length === 0 ? `
          <div class="favorites-empty-state">
            <div class="empty-icon">🖼️</div>
            <h3>${images.length === 0 ? 'No Verse Images Yet' : 'No Matching Verse Images'}</h3>
            <p>
              ${images.length === 0
                ? 'Open any saved verse in <strong>Favorites</strong> or <strong>Bookmarks</strong> and tap <strong>🖼️ Image</strong> to pick a photo from your phone and customize the verse overlay.'
                : 'Try clearing your search filter to see all saved verse images.'}
            </p>
            ${images.length === 0 ? `
              <button type="button" class="btn btn-primary btn-md" id="images-empty-fav-btn">
                ❤️ Go to Favorites
              </button>
            ` : `
              <button type="button" class="btn btn-secondary btn-sm" id="images-reset-search-btn">
                Clear Search
              </button>
            `}
          </div>
        ` : `
          <div class="images-grid" id="images-grid">
            ${filtered.map(item => {
              const ov = item.overlay || {};
              const imgUrl = item.imageBlob ? URL.createObjectURL(item.imageBlob) : '';
              if (imgUrl) activeObjUrls.push(imgUrl);
              const quoteText = ov.fontCase === 'uppercase'
                ? String(item.verseText || '').toUpperCase()
                : String(item.verseText || '');
              return `
                <div class="image-gallery-card" data-id="${escapeHtml(item.id)}">
                  <div class="image-gallery-thumb" data-action="edit" role="button" tabindex="0" title="Tap to edit">
                    ${imgUrl ? `<img src="${imgUrl}" alt="${escapeHtml(item.verseRef)}" class="image-gallery-bg" />` : ''}
                    <div
                      class="vie-overlay-box is-thumb bg-${escapeHtml(ov.textBg || 'scrim')}"
                      style="left:${ov.textX ?? 50}%; top:${ov.textY ?? 50}%; width:${ov.widthPct ?? 84}%; font-family:${escapeHtml(ov.fontFamily || 'Georgia, serif')}; font-size:${Math.max(10, Math.round((ov.fontSize || 20) * 0.65))}px; color:${escapeHtml(ov.fontColor || '#FFFFFF')};"
                    >
                      <div class="vie-overlay-quote">“${escapeHtml(quoteText)}”</div>
                      <div class="vie-overlay-ref">— ${escapeHtml(item.verseRef)} (${escapeHtml(item.translation || 'ESV')})</div>
                    </div>
                  </div>
                  <div class="image-gallery-card-footer">
                    <div class="image-gallery-meta">
                      <strong class="image-gallery-ref">${escapeHtml(item.verseRef)}</strong>
                      <span class="image-gallery-date">${formatDate(item.updatedAt || item.createdAt)}</span>
                    </div>
                    <div class="image-gallery-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="edit" title="Edit image & text">✏️ Edit</button>
                      <button type="button" class="btn btn-primary btn-sm" data-action="share" title="Share image">📤 Share</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="delete" title="Delete image">🗑️</button>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    attachListeners();
  }

  function attachListeners() {
    container.querySelector('#images-go-favorites-btn')?.addEventListener('click', () => navigate('/favorites'));
    container.querySelector('#images-go-bookmarks-btn')?.addEventListener('click', () => navigate('/bookmarks'));
    container.querySelector('#images-empty-fav-btn')?.addEventListener('click', () => navigate('/favorites'));
    container.querySelector('#images-reset-search-btn')?.addEventListener('click', () => {
      searchQuery = '';
      render();
    });

    const searchInput = container.querySelector('#images-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.trim();
        render();
      });
    }
    container.querySelector('#images-search-clear')?.addEventListener('click', () => {
      searchQuery = '';
      render();
    });

    container.querySelectorAll('.image-gallery-card').forEach(card => {
      const id = card.getAttribute('data-id');
      const item = images.find(i => i.id === id);
      if (!item) return;

      card.querySelectorAll('[data-action]').forEach(el => {
        el.addEventListener('click', async () => {
          const action = el.getAttribute('data-action');
          if (action === 'edit') {
            openVerseImageEditor({
              verseRef: item.verseRef,
              verseText: item.verseText,
              translation: item.translation,
              bookId: item.bookId,
              chapter: item.chapter,
              verse: item.verse,
              existingImage: item,
              onSaved: () => loadAndRender()
            });
          } else if (action === 'share') {
            await shareRenderedVerseImage(item, el);
          } else if (action === 'delete') {
            if (confirm(`Delete saved image for ${item.verseRef}?`)) {
              await deleteVerseImage(item.id);
              trackEvent('verse_image_deleted', { ref: item.verseRef });
              await loadAndRender();
            }
          }
        });
      });
    });
  }

  loadAndRender();
}
