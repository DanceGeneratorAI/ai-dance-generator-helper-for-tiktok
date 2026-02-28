// Content script for DanceGen Helper — runs on TikTok pages

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getVideoInfo') {
    const info = extractVideoInfo();
    sendResponse(info);
  }
  return true; // Keep message channel open for async response
});

/**
 * Extract video information from the current TikTok page.
 * Returns:
 *   - Single video object for detail pages and full-screen feed
 *   - { videos: [...] } array for profile/grid pages
 *   - { url: null } as fallback
 */
function extractVideoInfo() {
  const href = window.location.href;

  // Scenario 1 — Video detail page (/@user/video/123)
  if (/tiktok\.com\/@[\w.]+\/video\/\d+/.test(href)) {
    return extractFromDetailPage();
  }

  // Scenario 2 — User profile page (/@user) with video grid
  if (/tiktok\.com\/@[\w.]+\/?(\?|$)/.test(href)) {
    return extractFromProfile();
  }

  // Scenario 3 — Feed page (For You, Following, etc.)
  return extractFromFeed();
}

/* ------------------------------------------------------------------ */
/*  Scenario 1 — Detail page                                          */
/* ------------------------------------------------------------------ */
function extractFromDetailPage() {
  const url = window.location.href;

  // Try to get title from various DOM sources
  let title = getMetaContent('og:title')
    || getMetaContent('twitter:title')
    || document.title
    || null;

  // Try to get author from URL path
  let author = null;
  const authorMatch = url.match(/tiktok\.com\/@([\w.]+)/);
  if (authorMatch) {
    author = '@' + authorMatch[1];
  }

  // Fallback: try to get author from DOM
  if (!author) {
    const authorEl = document.querySelector('[data-e2e="browse-username"]')
      || document.querySelector('[data-e2e="video-author-uniqueid"]')
      || document.querySelector('h3[data-e2e="video-author-uniqueid"]');
    if (authorEl) {
      author = authorEl.textContent.trim();
    }
  }

  // Try to get cover from meta tags
  const cover = getMetaContent('og:image')
    || getMetaContent('twitter:image')
    || null;

  return { url, title, author, cover };
}

/* ------------------------------------------------------------------ */
/*  Scenario 2 — Profile / grid page                                   */
/* ------------------------------------------------------------------ */
function extractFromProfile() {
  const videoLinks = document.querySelectorAll('a[href*="/video/"]');
  if (videoLinks.length === 0) {
    return { url: null, title: null, author: null };
  }

  // Extract author from page URL
  const pageAuthorMatch = window.location.href.match(/tiktok\.com\/@([\w.]+)/);
  const pageAuthor = pageAuthorMatch ? '@' + pageAuthorMatch[1] : null;

  // Deduplicate by video ID and collect visible videos
  const seen = new Set();
  const videos = [];

  videoLinks.forEach(link => {
    const href = link.getAttribute('href');
    if (!href || !href.includes('/video/')) return;

    const videoIdMatch = href.match(/\/video\/(\d+)/);
    if (!videoIdMatch) return;
    const videoId = videoIdMatch[1];

    if (seen.has(videoId)) return;
    seen.add(videoId);

    const fullUrl = href.startsWith('http') ? href : 'https://www.tiktok.com' + href;

    // Try to get thumbnail from nearby img (multiple strategies)
    let cover = null;
    const container = link.closest('[class*="ItemContainer"]')
      || link.closest('[class*="item-container"]')
      || link.closest('[class*="video-card"]')
      || link.parentElement?.parentElement
      || link.parentElement;
    if (container) {
      const img = container.querySelector('img[src*="tiktokcdn"]')
        || container.querySelector('img[src*="tiktok"]')
        || container.querySelector('picture img')
        || container.querySelector('img[src^="http"]');
      if (img && img.src) cover = img.src;
    }

    videos.push({
      url: fullUrl.split('?')[0],
      author: pageAuthor,
      title: null,
      cover,
    });
  });

  if (videos.length === 0) {
    return { url: null, title: null, author: null };
  }

  // If only one video, return it directly
  if (videos.length === 1) {
    return videos[0];
  }

  return { videos };
}

/* ------------------------------------------------------------------ */
/*  Scenario 3 — Feed page                                            */
/* ------------------------------------------------------------------ */
function extractFromFeed() {
  // Strategy 1: Find video links via <a href="/video/">
  const videoLinks = document.querySelectorAll('a[href*="/video/"]');
  if (videoLinks.length > 0) {
    const result = pickClosestVideoLink(videoLinks);
    if (result) return result;
  }

  // Strategy 2: Find the currently playing <video> element and trace to its container
  const videos = document.querySelectorAll('video');
  for (const video of videos) {
    const rect = video.getBoundingClientRect();
    // Find the video that's currently visible in viewport
    if (rect.top >= -100 && rect.top < window.innerHeight && rect.width > 100) {
      const container = video.closest('[data-e2e="recommend-list-item-container"]')
        || video.closest('[data-e2e="feed-item"]')
        || video.closest('[class*="DivItemContainer"]')
        || video.closest('[class*="feed-item"]')
        || video.closest('[class*="video-card"]');

      if (container) {
        const link = container.querySelector('a[href*="/video/"]')
          || container.querySelector('a[href*="/@"]');
        if (link && link.href.includes('/video/')) {
          return extractInfoFromLink(link);
        }
      }

      // Strategy 3: look for any nearby link with video URL
      let el = video.parentElement;
      for (let i = 0; i < 8 && el; i++) {
        const link = el.querySelector('a[href*="/video/"]');
        if (link) return extractInfoFromLink(link);
        el = el.parentElement;
      }
    }
  }

  // Strategy 4: Check meta tags (TikTok updates og:url on feed scroll)
  const ogUrl = getMetaContent('og:url');
  if (ogUrl && /\/video\/\d+/.test(ogUrl)) {
    const author = extractAuthorFromUrl(ogUrl);
    const title = getMetaContent('og:title') || document.title || null;
    const cover = getMetaContent('og:image') || null;
    return { url: ogUrl, title, author, cover };
  }

  return { url: null, title: null, author: null };
}

function pickClosestVideoLink(links) {
  const viewportCenterY = window.innerHeight / 2;
  const viewportCenterX = window.innerWidth / 2;
  let closestLink = null;
  let closestDist = Infinity;

  links.forEach(link => {
    const rect = link.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) return;

    const linkCenterY = rect.top + rect.height / 2;
    const linkCenterX = rect.left + rect.width / 2;
    const dist = Math.hypot(linkCenterX - viewportCenterX, linkCenterY - viewportCenterY);

    if (dist < closestDist) {
      closestDist = dist;
      closestLink = link;
    }
  });

  if (!closestLink) return null;
  return extractInfoFromLink(closestLink);
}

function extractInfoFromLink(link) {
  const url = link.href;
  const author = extractAuthorFromUrl(url);

  let title = null;
  const container = link.closest('[data-e2e="recommend-list-item-container"]')
    || link.closest('[data-e2e="feed-item"]')
    || link.closest('[class*="DivItemContainer"]')
    || link.closest('[class*="video-feed"]')
    || link.closest('[class*="item-container"]')
    || link.parentElement;

  if (container) {
    const descEl = container.querySelector('[data-e2e="video-desc"]')
      || container.querySelector('[class*="video-meta-caption"]');
    if (descEl) {
      title = descEl.textContent.trim().substring(0, 200);
    }
  }

  return { url, title, author };
}

function extractAuthorFromUrl(url) {
  const match = url.match(/tiktok\.com\/@([\w.]+)/);
  return match ? '@' + match[1] : null;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */
function getMetaContent(name) {
  const el = document.querySelector(`meta[property="${name}"]`)
    || document.querySelector(`meta[name="${name}"]`);
  return el ? el.getAttribute('content') : null;
}
