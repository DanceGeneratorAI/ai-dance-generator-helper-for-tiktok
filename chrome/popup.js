// Popup script for DanceGen Helper

const SITE_URL = 'https://dancegenerator.ai';
const TIKTOK_URL_REGEX = /^https?:\/\/(www\.|vm\.|vt\.)?tiktok\.com\/.+/i;

document.addEventListener('DOMContentLoaded', async () => {
  // Apply i18n translations
  applyI18n();

  // Get the current active tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab || !tab.url || !tab.url.includes('tiktok.com')) {
    showState('state-not-tiktok');
    return;
  }

  // We're on TikTok — always show the manual paste section
  document.getElementById('manual-section').style.display = 'block';

  // Try to get video info from the content script
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { action: 'getVideoInfo' });

    if (response && response.videos && response.videos.length > 0) {
      showVideoList(response.videos);
    } else if (response && response.url) {
      // Single video — show it in the same grid
      showVideoList([response]);
    } else {
      showState('state-fallback');
    }
  } catch (err) {
    // Content script may not be injected yet (e.g. page just loaded)
    console.warn('Could not reach content script:', err.message);
    showState('state-fallback');
  }

  // Manual send button
  document.getElementById('btn-send').addEventListener('click', () => {
    handleManualSend();
  });

  // Allow Enter key in the input
  document.getElementById('input-url').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      handleManualSend();
    }
  });
});

/* ------------------------------------------------------------------ */
/*  UI Helpers                                                         */
/* ------------------------------------------------------------------ */

function showState(stateId) {
  document.querySelectorAll('.state').forEach(el => el.style.display = 'none');
  const target = document.getElementById(stateId);
  if (target) {
    target.style.display = 'block';
  }
}

function showVideoList(videos) {
  showState('state-videos');

  const listEl = document.getElementById('video-list');
  listEl.innerHTML = '';

  videos.forEach((video, index) => {
    const item = document.createElement('div');
    item.className = 'video-list-item';
    item.title = video.url;

    // Index badge
    const badge = document.createElement('span');
    badge.className = 'item-index';
    badge.textContent = index + 1;
    item.appendChild(badge);

    // Thumbnail or placeholder (oEmbed will fill in missing covers)
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.style.display = video.cover ? '' : 'none';
    if (video.cover) img.src = video.cover;
    item.appendChild(img);

    const ph = document.createElement('div');
    ph.className = 'item-placeholder';
    ph.textContent = '▶';
    ph.style.display = video.cover ? 'none' : '';
    item.appendChild(ph);

    // Async fetch cover via oEmbed if missing
    if (!video.cover && video.url) {
      fetchOembedCover(video.url).then(coverUrl => {
        if (coverUrl) {
          img.src = coverUrl;
          img.style.display = '';
          ph.style.display = 'none';
        }
      });
    }

    // Bottom overlay with author
    if (video.author) {
      const overlay = document.createElement('div');
      overlay.className = 'item-overlay';
      overlay.textContent = video.author;
      item.appendChild(overlay);
    }

    item.addEventListener('click', () => {
      openDanceGenerator(video.url);
    });

    listEl.appendChild(item);
  });
}

function handleManualSend() {
  const input = document.getElementById('input-url');
  const errorEl = document.getElementById('paste-error');
  const url = input.value.trim();

  if (!url || !TIKTOK_URL_REGEX.test(url)) {
    errorEl.style.display = 'block';
    input.focus();
    return;
  }

  errorEl.style.display = 'none';
  openDanceGenerator(url);
}

function openDanceGenerator(tiktokUrl) {
  const targetUrl = SITE_URL + '/?tiktok_url=' + encodeURIComponent(tiktokUrl) + '#generator';
  chrome.tabs.create({ url: targetUrl });
}

/* ------------------------------------------------------------------ */
/*  oEmbed fallback for missing thumbnails                             */
/* ------------------------------------------------------------------ */

async function fetchOembedCover(videoUrl) {
  try {
    const resp = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.thumbnail_url || null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Footer links — open via chrome.tabs.create (popup blocks default)  */
/* ------------------------------------------------------------------ */

document.querySelectorAll('.footer a[href]').forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: link.href });
  });
});

/* ------------------------------------------------------------------ */
/*  i18n                                                               */
/* ------------------------------------------------------------------ */

function applyI18n() {
  // Text content
  document.querySelectorAll('[data-i18n]').forEach(element => {
    const messageKey = element.getAttribute('data-i18n');
    const message = chrome.i18n.getMessage(messageKey);
    if (message) {
      element.textContent = message;
    }
  });

  // Placeholder attributes
  document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
    const messageKey = element.getAttribute('data-i18n-placeholder');
    const message = chrome.i18n.getMessage(messageKey);
    if (message) {
      element.setAttribute('placeholder', message);
    }
  });
}
