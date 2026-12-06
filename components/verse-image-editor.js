import {
  saveVerseImage,
  compressImageFileToBlob
} from '../images-store.js?v=20261206_v7';
import { trackEvent } from '../analytics.js?v=20261206_v7';

export const IMAGE_OVERLAY_FONTS = [
  { label: 'Classic Serif (Georgia)', value: 'Georgia, serif' },
  { label: 'Editorial (Lora)', value: "'Lora', Georgia, serif" },
  { label: 'Modern Sans (Arial)', value: 'Arial, -apple-system, sans-serif' },
  { label: 'Display (Playfair)', value: "'Playfair Display', Georgia, serif" },
  { label: 'Clean Sans (Montserrat)', value: "'Montserrat', sans-serif" },
  { label: 'Readable (Merriweather)', value: "'Merriweather', Georgia, serif" },
  { label: 'Handwritten (Caveat)', value: "'Caveat', cursive" },
  { label: 'Typewriter (Courier)', value: "'Courier New', monospace" }
];

const QUICK_COLORS = ['#FFFFFF', '#0F172A', '#FDE047', '#38BDF8', '#FDA4AF', '#86EFAC'];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildVerseShareUrl(bookId, chapter, verse) {
  const basePath = (window.location.hostname.endsWith('github.io') && window.location.pathname.startsWith('/bible'))
    ? '/bible'
    : '';
  return `${window.location.origin}${basePath}/read/${bookId}/${chapter}?verse=${verse || 1}`;
}

export async function shareVerseText({ verseRef, verseText, translation = 'ESV', bookId, chapter, verse, triggerEl = null }) {
  const cleanText = String(verseText || '').trim();
  const refLabel = `${verseRef}${translation ? ` (${translation})` : ''}`;
  const shareUrl = buildVerseShareUrl(bookId, chapter, verse);
  const shareTitle = `Promises — ${refLabel}`;
  const shareBody = cleanText ? `“${cleanText}”\n— ${refLabel}` : refLabel;

  trackEvent('verse_share_click', { ref: verseRef, translation });

  if (navigator.share) {
    try {
      await navigator.share({
        title: shareTitle,
        text: shareBody,
        url: shareUrl
      });
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
    }
  }

  try {
    await navigator.clipboard.writeText(`${shareBody}\n${shareUrl}`);
    if (triggerEl) {
      const prevHtml = triggerEl.innerHTML;
      triggerEl.innerHTML = '✓';
      setTimeout(() => {
        if (triggerEl.isConnected) triggerEl.innerHTML = prevHtml;
      }, 1500);
    }
    return true;
  } catch (e) {
    return false;
  }
}

function wrapCanvasLines(ctx, text, maxWidth) {
  const paragraphs = String(text || '').split('\n');
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export async function renderVerseImageToBlob(record) {
  const overlay = {
    textX: 50,
    textY: 50,
    widthPct: 84,
    fontFamily: IMAGE_OVERLAY_FONTS[0].value,
    fontSize: 24,
    fontColor: '#FFFFFF',
    fontCase: 'none',
    textBg: 'scrim',
    ...(record.overlay || {})
  };

  let imgEl = null;
  let objUrl = null;
  if (record.imageBlob) {
    objUrl = URL.createObjectURL(record.imageBlob);
    try {
      imgEl = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to load saved image'));
        el.src = objUrl;
      });
    } finally {
      if (objUrl) URL.revokeObjectURL(objUrl);
    }
  }

  const canvas = document.createElement('canvas');
  const width = imgEl ? (imgEl.naturalWidth || imgEl.width || 1080) : 1080;
  const height = imgEl ? (imgEl.naturalHeight || imgEl.height || 1080) : 1080;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (imgEl) {
    ctx.drawImage(imgEl, 0, 0, width, height);
  } else {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // Scale font size relative to preview stage (~340px wide) so export matches preview proportions
  const scaleFactor = width / 340;
  const fontPx = Math.round((Number(overlay.fontSize) || 22) * scaleFactor);
  const refPx = Math.max(Math.round(fontPx * 0.56), Math.round(13 * scaleFactor));
  const maxBoxWidth = width * ((Number(overlay.widthPct) || 84) / 100);
  const padX = Math.round(14 * scaleFactor);
  const padY = Math.round(12 * scaleFactor);

  const rawText = String(record.verseText || '').trim();
  const displayQuote = overlay.fontCase === 'uppercase' ? rawText.toUpperCase() : rawText;
  const quotedText = displayQuote ? `“${displayQuote}”` : '';
  const refLine = `— ${record.verseRef || ''}${record.translation ? ` (${record.translation})` : ''}`;

  ctx.font = `600 ${fontPx}px ${overlay.fontFamily}`;
  const textLines = quotedText ? wrapCanvasLines(ctx, quotedText, maxBoxWidth - padX * 2) : [];
  const lineHeight = Math.round(fontPx * 1.32);

  ctx.font = `700 ${refPx}px ${overlay.fontFamily}`;
  const refHeight = Math.round(refPx * 1.5);

  const totalTextHeight = textLines.length * lineHeight + (textLines.length > 0 ? Math.round(8 * scaleFactor) : 0) + refHeight;
  const boxHeight = totalTextHeight + padY * 2;
  const boxWidth = maxBoxWidth;

  let centerX = (Number(overlay.textX) / 100) * width;
  let centerY = (Number(overlay.textY) / 100) * height;
  centerX = Math.max(boxWidth / 2 + 8, Math.min(width - boxWidth / 2 - 8, centerX));
  centerY = Math.max(boxHeight / 2 + 8, Math.min(height - boxHeight / 2 - 8, centerY));

  const boxLeft = centerX - boxWidth / 2;
  const boxTop = centerY - boxHeight / 2;

  ctx.save();
  if (overlay.textBg === 'dark') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
    drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, Math.round(14 * scaleFactor));
    ctx.fill();
  } else if (overlay.textBg === 'light') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, Math.round(14 * scaleFactor));
    ctx.fill();
  } else if (overlay.textBg === 'scrim') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = Math.round(14 * scaleFactor);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(2 * scaleFactor);
  }

  ctx.fillStyle = overlay.fontColor || '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  ctx.font = `600 ${fontPx}px ${overlay.fontFamily}`;
  let y = boxTop + padY;
  for (const line of textLines) {
    ctx.fillText(line, centerX, y);
    y += lineHeight;
  }

  if (textLines.length > 0) y += Math.round(8 * scaleFactor);
  ctx.font = `700 ${refPx}px ${overlay.fontFamily}`;
  ctx.fillText(refLine, centerX, y);
  ctx.restore();

  return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

function triggerPngDownload(blob, fileName) {
  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
}

export async function downloadRenderedVerseImage(record, triggerEl = null) {
  const prevHtml = triggerEl ? triggerEl.innerHTML : '';
  if (triggerEl) {
    triggerEl.disabled = true;
    triggerEl.innerHTML = '⏳';
  }
  try {
    const blob = await renderVerseImageToBlob(record);
    if (!blob) throw new Error('Could not render image');
    const safeSlug = String(record.verseRef || 'verse').replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    triggerPngDownload(blob, `${safeSlug}.png`);
    trackEvent('verse_image_download', { ref: record.verseRef });
    return true;
  } finally {
    if (triggerEl && triggerEl.isConnected) {
      triggerEl.disabled = false;
      triggerEl.innerHTML = prevHtml;
    }
  }
}

export async function shareRenderedVerseImage(record, triggerEl = null) {
  const prevText = triggerEl ? triggerEl.innerHTML : '';
  if (triggerEl) {
    triggerEl.disabled = true;
    triggerEl.innerHTML = '⏳';
  }
  try {
    const blob = await renderVerseImageToBlob(record);
    if (!blob) throw new Error('Could not render image');
    const safeSlug = String(record.verseRef || 'verse').replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const fileName = `${safeSlug}.png`;
    const file = new File([blob], fileName, { type: 'image/png' });

    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `${record.verseRef || 'Scripture'} (${record.translation || 'ESV'})`,
          files: [file]
        });
        trackEvent('verse_image_share_success', { ref: record.verseRef });
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
      }
    }

    // Fallback: download image file directly
    triggerPngDownload(blob, fileName);
    trackEvent('verse_image_download', { ref: record.verseRef });
    return true;
  } finally {
    if (triggerEl && triggerEl.isConnected) {
      triggerEl.disabled = false;
      triggerEl.innerHTML = prevText;
    }
  }
}

export function openVerseImageEditor({
  verseRef,
  verseText,
  translation = 'ESV',
  bookId,
  chapter,
  verse,
  existingImage = null,
  onSaved = null
}) {
  const existingModal = document.getElementById('verse-image-editor-backdrop');
  if (existingModal) existingModal.remove();

  let currentImageBlob = existingImage?.imageBlob || null;
  let previewObjUrl = currentImageBlob ? URL.createObjectURL(currentImageBlob) : null;
  let savedRecordId = existingImage?.id || null;
  let savedCreatedAt = existingImage?.createdAt || null;

  const overlay = {
    textX: 50,
    textY: 50,
    widthPct: 84,
    fontFamily: IMAGE_OVERLAY_FONTS[0].value,
    fontSize: 20,
    fontColor: '#FFFFFF',
    fontCase: 'none',
    textBg: 'scrim',
    ...(existingImage?.overlay || {})
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'typing-options-backdrop vie-backdrop';
  backdrop.id = 'verse-image-editor-backdrop';
  backdrop.innerHTML = `
    <div class="typing-options-card vie-card" role="dialog" aria-modal="true" aria-label="Create Verse Image">
      <div class="typing-options-header">
        <div>
          <h2 class="typing-options-title">🖼️ Verse Image</h2>
          <p class="vie-subtitle">${escapeHtml(verseRef)} (${escapeHtml(translation)}) — drag text to position</p>
        </div>
        <button type="button" class="options-close-btn" id="vie-close-btn" aria-label="Close">✕</button>
      </div>

      <div class="vie-body">
        <div class="vie-stage-wrap">
          <div class="vie-stage ${previewObjUrl ? 'has-photo' : ''}" id="vie-stage">
            ${previewObjUrl ? `<img src="${previewObjUrl}" alt="" class="vie-bg-img" id="vie-bg-img" />` : `
              <div class="vie-empty-photo-hint" id="vie-empty-hint">
                <span>📷 Tap “Choose Photo” below to pick a photo from your device</span>
              </div>
            `}
            <div class="vie-overlay-box bg-${overlay.textBg}" id="vie-overlay-box">
              <div class="vie-overlay-quote" id="vie-overlay-quote">“${escapeHtml(verseText)}”</div>
              <div class="vie-overlay-ref" id="vie-overlay-ref">— ${escapeHtml(verseRef)} (${escapeHtml(translation)})</div>
            </div>
          </div>
        </div>

        <div class="vie-controls">
          <div class="vie-control-row">
            <label class="btn btn-secondary btn-sm vie-photo-picker-btn" for="vie-file-input">
              📷 ${previewObjUrl ? 'Change Photo' : 'Choose Photo from Phone'}
            </label>
            <input type="file" id="vie-file-input" accept="image/*" hidden />
          </div>

          <div class="vie-control-row vie-font-row">
            <select class="vie-font-select" id="vie-font-select" aria-label="Font family">
              ${IMAGE_OVERLAY_FONTS.map(f => `
                <option value="${escapeHtml(f.value)}" ${f.value === overlay.fontFamily ? 'selected' : ''}>${escapeHtml(f.label)}</option>
              `).join('')}
            </select>
            <div class="vie-size-group">
              <button type="button" class="btn btn-secondary btn-xs" id="vie-size-down" title="Smaller text">A−</button>
              <span class="vie-size-lbl" id="vie-size-lbl">${overlay.fontSize}px</span>
              <button type="button" class="btn btn-secondary btn-xs" id="vie-size-up" title="Larger text">A+</button>
              <button type="button" class="btn btn-secondary btn-xs ${overlay.fontCase === 'uppercase' ? 'is-active' : ''}" id="vie-case-btn" title="Toggle Uppercase">AA</button>
            </div>
          </div>

          <div class="vie-control-row vie-width-row">
            <label for="vie-width-slider" class="vie-control-label">Width</label>
            <input type="range" id="vie-width-slider" class="vie-width-slider" min="35" max="96" step="1" value="${overlay.widthPct}" aria-label="Text box width" />
            <span class="vie-width-lbl" id="vie-width-lbl">${overlay.widthPct}%</span>
          </div>

          <div class="vie-control-row vie-style-row">
            <div class="vie-color-swatches" id="vie-color-swatches">
              ${QUICK_COLORS.map(c => `
                <button type="button" class="vie-swatch ${overlay.fontColor.toUpperCase() === c ? 'is-active' : ''}" data-color="${c}" style="background:${c};" aria-label="Text color ${c}"></button>
              `).join('')}
              <input type="color" id="vie-color-picker" class="vie-color-input" value="${escapeHtml(overlay.fontColor)}" aria-label="Custom text color" />
            </div>
            <div class="vie-bg-pills" id="vie-bg-pills">
              <button type="button" class="vie-bg-pill ${overlay.textBg === 'scrim' ? 'is-active' : ''}" data-bg="scrim">Shadow</button>
              <button type="button" class="vie-bg-pill ${overlay.textBg === 'dark' ? 'is-active' : ''}" data-bg="dark">Dark</button>
              <button type="button" class="vie-bg-pill ${overlay.textBg === 'light' ? 'is-active' : ''}" data-bg="light">Light</button>
              <button type="button" class="vie-bg-pill ${overlay.textBg === 'none' ? 'is-active' : ''}" data-bg="none">None</button>
            </div>
          </div>
        </div>
      </div>

      <div class="vie-footer">
        <button type="button" class="btn btn-secondary btn-sm" id="vie-save-btn">💾 Save to Images</button>
        <button type="button" class="btn btn-primary btn-sm" id="vie-share-btn">📤 Share Image</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const stage = backdrop.querySelector('#vie-stage');
  const box = backdrop.querySelector('#vie-overlay-box');
  const quoteEl = backdrop.querySelector('#vie-overlay-quote');
  const sizeLbl = backdrop.querySelector('#vie-size-lbl');
  const widthSlider = backdrop.querySelector('#vie-width-slider');
  const widthLbl = backdrop.querySelector('#vie-width-lbl');
  const fileInput = backdrop.querySelector('#vie-file-input');
  const photoBtnLabel = backdrop.querySelector('.vie-photo-picker-btn');
  const saveBtn = backdrop.querySelector('#vie-save-btn');
  const shareBtn = backdrop.querySelector('#vie-share-btn');

  function applyOverlayStyles() {
    box.style.left = `${overlay.textX}%`;
    box.style.top = `${overlay.textY}%`;
    box.style.width = `${overlay.widthPct}%`;
    box.style.fontFamily = overlay.fontFamily;
    box.style.fontSize = `${overlay.fontSize}px`;
    box.style.color = overlay.fontColor;
    quoteEl.style.textTransform = overlay.fontCase === 'uppercase' ? 'uppercase' : 'none';
    box.className = `vie-overlay-box bg-${overlay.textBg}`;
    sizeLbl.textContent = `${overlay.fontSize}px`;
    if (widthLbl) widthLbl.textContent = `${overlay.widthPct}%`;
  }
  applyOverlayStyles();

  // Drag to reposition overlay text (touch + mouse via Pointer Events)
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPctX = overlay.textX;
  let startPctY = overlay.textY;

  box.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startPctX = overlay.textX;
    startPctY = overlay.textY;
    if (box.setPointerCapture) box.setPointerCapture(e.pointerId);
  });

  box.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dxPct = ((e.clientX - dragStartX) / rect.width) * 100;
    const dyPct = ((e.clientY - dragStartY) / rect.height) * 100;
    overlay.textX = Math.max(12, Math.min(88, Math.round((startPctX + dxPct) * 10) / 10));
    overlay.textY = Math.max(10, Math.min(90, Math.round((startPctY + dyPct) * 10) / 10));
    applyOverlayStyles();
  });

  const endDrag = () => { dragging = false; };
  box.addEventListener('pointerup', endDrag);
  box.addEventListener('pointercancel', endDrag);

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      currentImageBlob = await compressImageFileToBlob(file);
      if (previewObjUrl) URL.revokeObjectURL(previewObjUrl);
      previewObjUrl = URL.createObjectURL(currentImageBlob);
      stage.classList.add('has-photo');
      const emptyHint = backdrop.querySelector('#vie-empty-hint');
      if (emptyHint) emptyHint.remove();
      let imgEl = backdrop.querySelector('#vie-bg-img');
      if (!imgEl) {
        imgEl = document.createElement('img');
        imgEl.id = 'vie-bg-img';
        imgEl.className = 'vie-bg-img';
        imgEl.alt = '';
        stage.prepend(imgEl);
      }
      imgEl.src = previewObjUrl;
      if (photoBtnLabel) photoBtnLabel.textContent = '📷 Change Photo';
    } catch (e) {}
  });

  backdrop.querySelector('#vie-font-select').addEventListener('change', (e) => {
    overlay.fontFamily = e.target.value;
    applyOverlayStyles();
  });

  backdrop.querySelector('#vie-size-down').addEventListener('click', () => {
    overlay.fontSize = Math.max(12, overlay.fontSize - 2);
    applyOverlayStyles();
  });
  backdrop.querySelector('#vie-size-up').addEventListener('click', () => {
    overlay.fontSize = Math.min(40, overlay.fontSize + 2);
    applyOverlayStyles();
  });

  const caseBtn = backdrop.querySelector('#vie-case-btn');
  caseBtn.addEventListener('click', () => {
    overlay.fontCase = overlay.fontCase === 'uppercase' ? 'none' : 'uppercase';
    caseBtn.classList.toggle('is-active', overlay.fontCase === 'uppercase');
    applyOverlayStyles();
  });

  if (widthSlider) {
    widthSlider.addEventListener('input', (e) => {
      overlay.widthPct = Math.max(35, Math.min(96, Number(e.target.value) || 84));
      applyOverlayStyles();
    });
  }

  const swatches = backdrop.querySelectorAll('.vie-swatch');
  const colorPicker = backdrop.querySelector('#vie-color-picker');
  swatches.forEach(btn => {
    btn.addEventListener('click', () => {
      overlay.fontColor = btn.getAttribute('data-color');
      colorPicker.value = overlay.fontColor;
      swatches.forEach(s => s.classList.toggle('is-active', s === btn));
      applyOverlayStyles();
    });
  });
  colorPicker.addEventListener('input', (e) => {
    overlay.fontColor = e.target.value;
    swatches.forEach(s => s.classList.remove('is-active'));
    applyOverlayStyles();
  });

  const bgPills = backdrop.querySelectorAll('.vie-bg-pill');
  bgPills.forEach(pill => {
    pill.addEventListener('click', () => {
      overlay.textBg = pill.getAttribute('data-bg');
      bgPills.forEach(p => p.classList.toggle('is-active', p === pill));
      applyOverlayStyles();
    });
  });

  async function persistRecord() {
    const record = await saveVerseImage({
      id: savedRecordId,
      createdAt: savedCreatedAt,
      verseKey: `${bookId}:${chapter}:${verse}`,
      bookId,
      chapter,
      verse,
      verseRef,
      verseText,
      translation,
      imageBlob: currentImageBlob,
      overlay: { ...overlay }
    });
    savedRecordId = record.id;
    savedCreatedAt = record.createdAt;
    if (onSaved) onSaved(record);
    return record;
  }

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    saveBtn.textContent = '⏳ Saving...';
    try {
      await persistRecord();
      trackEvent('verse_image_saved', { ref: verseRef });
      saveBtn.textContent = '✓ Saved!';
      setTimeout(() => {
        if (saveBtn.isConnected) {
          saveBtn.disabled = false;
          saveBtn.textContent = '💾 Save to Images';
        }
      }, 1400);
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = '💾 Save to Images';
    }
  });

  shareBtn.addEventListener('click', async () => {
    const record = {
      id: savedRecordId,
      verseRef,
      verseText,
      translation,
      imageBlob: currentImageBlob,
      overlay: { ...overlay }
    };
    await shareRenderedVerseImage(record, shareBtn);
  });

  function closeEditor() {
    if (previewObjUrl) URL.revokeObjectURL(previewObjUrl);
    backdrop.remove();
  }

  backdrop.querySelector('#vie-close-btn').addEventListener('click', closeEditor);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeEditor();
  });
}
