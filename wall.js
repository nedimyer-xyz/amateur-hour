const atlasPositions = new Map(clips.map((clip, index) => [clip.src, index]));
for (let index = clips.length - 1; index > 0; index--) {
  const other = Math.floor(Math.random() * (index + 1));
  [clips[index], clips[other]] = [clips[other], clips[index]];
}

const byId = id => document.getElementById(id);
const wall = byId('wall');
const tiles = byId('tiles');
const canvas = byId('mosaic');
const context = canvas.getContext('2d', { alpha: false });
const sound = byId('sound');
const hint = byId('hint');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const poster = new Image();
const atlas = document.createElement('video');
atlas.muted = true;
atlas.defaultMuted = true;
atlas.loop = true;
atlas.playsInline = true;
atlas.setAttribute('aria-hidden', 'true');
atlas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:fill;pointer-events:none;z-index:-1';
wall.prepend(atlas);
const player = document.createElement('video');
player.playsInline = true;
player.loop = true;
player.preload = 'metadata';

let active = -1;
let activeByTap = false;
let lastPointerType;
let soundMode = 'auto';
let canHear = false;
let paused = reducedMotion.matches;
let revision = 0;
let atlasStarting = false;
let previousPreview = -1;
let rects = [];
let lastColumns;
const buttons = [];
const atlasColumns = 8;
const atlasRows = 6;
const hoverDuration = 1000;
const revealTrailDuration = 540;
let hoverIndex = -1;
let hoverTimer;
let hoverThumbnail;
let revealFrame;
let revealPoints = [];
let revealPointer;
const revealCanvas = document.createElement('canvas');
revealCanvas.className = 'cursor-reveal';
revealCanvas.setAttribute('aria-hidden', 'true');
const revealContext = revealCanvas.getContext('2d');
const revealMask = document.createElement('canvas');
const revealMaskContext = revealMask.getContext('2d');

function updateHint(message) {
  hint.textContent = message || '';
}
function updateSound() {
  const enabled = soundMode === 'on' || (soundMode === 'auto' && canHear);
  sound.setAttribute('aria-pressed', String(enabled));
  sound.setAttribute('aria-label', enabled ? 'Mute sound' : 'Enable sound');
}
function drawTile(target, source, index, x, y, width, height, color) {
  if (!width || !height) return;
  const atlasWidth = source.videoWidth || source.naturalWidth;
  const styleHeight = (source.videoHeight || source.naturalHeight) / 2;
  if (!atlasWidth || !styleHeight) return;

  const tileWidth = atlasWidth / atlasColumns;
  const tileHeight = styleHeight / atlasRows;
  const cropWidth = Math.min(tileWidth, tileHeight * width / height);
  const cropHeight = Math.min(tileHeight, tileWidth * height / width);
  const atlasIndex = atlasPositions.get(clips[index].src);
  const sourceX = (atlasIndex % atlasColumns) * tileWidth + (tileWidth - cropWidth) / 2;
  const sourceY = (color ? 0 : styleHeight) + Math.floor(atlasIndex / atlasColumns) * tileHeight + (tileHeight - cropHeight) / 2;
  target.imageSmoothingEnabled = color;
  target.drawImage(source, sourceX, sourceY, cropWidth, cropHeight, x, y, width, height);
}

function paint() {
  const source = atlas.readyState >= 2 ? atlas : poster;
  for (let index = 0; index < rects.length; index++) {
    const { x, y, w, h } = rects[index];
    drawTile(context, source, index, x, y, w, h, index === active);
  }
  if (active >= 0) paintTile(active);
}

function trackReveal(event) {
  const tile = buttons[hoverIndex];
  const bounds = tile.getBoundingClientRect();
  const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top, time: performance.now() };
  revealPointer = point;
  const last = revealPoints.at(-1);
  if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= 7) revealPoints.push(point);
  if (revealPoints.length > 24) revealPoints.shift();
}

function paintReveal(now) {
  const { w, h } = rects[hoverIndex];
  if (w && h) {
    if (revealCanvas.width !== w || revealCanvas.height !== h) {
      revealCanvas.width = revealMask.width = w;
      revealCanvas.height = revealMask.height = h;
    }
    revealContext.clearRect(0, 0, w, h);
    const video = hoverThumbnail;
    if (video?.classList.contains('ready') && video.readyState >= 2) {
      const width = Math.min(video.videoWidth, video.videoHeight * w / h);
      const height = Math.min(video.videoHeight, video.videoWidth * h / w);
      revealContext.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2, width, height, 0, 0, w, h);
    } else {
      drawTile(revealContext, atlas.readyState >= 2 ? atlas : poster, hoverIndex, 0, 0, w, h, true);
    }
    const bounds = buttons[hoverIndex].getBoundingClientRect();
    const latest = revealPointer;
    revealPoints = revealPoints.filter(point => now - point.time < revealTrailDuration);
    revealMaskContext.clearRect(0, 0, w, h);
    for (const point of [...revealPoints, latest]) {
      const fresh = point === latest ? 1 : Math.max(0, 1 - (now - point.time) / revealTrailDuration);
      const x = point.x * w / bounds.width;
      const y = point.y * h / bounds.height;
      const radius = Math.min(72, Math.max(34, w * .49)) * (.68 + .32 * fresh);
      revealMaskContext.globalAlpha = point === latest ? 1 : fresh * .76;
      revealMaskContext.beginPath();
      revealMaskContext.arc(x, y, radius * .75, 0, Math.PI * 2);
      revealMaskContext.fill();
      // Align the dots to the thumbnail so the bitmap edge follows the brush without flickering.
      const spacing = 4;
      for (let row = Math.floor((y - radius) / spacing); row <= (y + radius) / spacing; row++) {
        for (let col = Math.floor((x - radius) / spacing); col <= (x + radius) / spacing; col++) {
          const px = col * spacing;
          const py = row * spacing;
          const distance = Math.hypot(px - x, py - y) / radius;
          if (distance > .72 && distance < 1) {
            const dot = .8 + (1 - distance) * 8;
            revealMaskContext.fillRect(px - dot / 2, py - dot / 2, dot, dot);
          }
        }
      }
    }
    revealContext.globalCompositeOperation = 'destination-in';
    revealContext.drawImage(revealMask, 0, 0);
    revealContext.globalCompositeOperation = 'source-over';
  }
  revealFrame = requestAnimationFrame(paintReveal);
}

function showSharpThumbnail(index) {
  const clip = clips[index];
  const thumbnail = document.createElement('video');
  thumbnail.className = 'sharp-thumbnail';
  thumbnail.setAttribute('aria-hidden', 'true');
  thumbnail.muted = true;
  thumbnail.defaultMuted = true;
  thumbnail.playsInline = true;
  thumbnail.addEventListener('loadedmetadata', () => {
    if (hoverThumbnail === thumbnail) {
      thumbnail.currentTime = Math.min(clip.offset + atlas.currentTime, thumbnail.duration - .2);
    }
  }, { once: true });
  thumbnail.addEventListener('seeked', () => thumbnail.classList.add('ready'), { once: true });
  thumbnail.src = clip.src;
  hoverThumbnail = thumbnail;
  buttons[index].append(thumbnail);
  thumbnail.play().catch(() => {});
}

function leaveRevealTrail(tile) {
  if (revealCanvas.parentElement !== tile) return;
  tile.querySelector('.cursor-reveal-trail')?.remove();
  const trail = revealCanvas.cloneNode();
  trail.classList.add('cursor-reveal-trail');
  trail.getContext('2d').drawImage(revealCanvas, 0, 0);
  tile.append(trail);
  trail.addEventListener('animationend', () => trail.remove(), { once: true });
}

function clearHover() {
  clearTimeout(hoverTimer);
  hoverIndex = -1;
  cancelAnimationFrame(revealFrame);
  revealCanvas.remove();
  revealContext.clearRect(0, 0, revealCanvas.width, revealCanvas.height);
  revealPoints = [];
  revealPointer = undefined;
  if (hoverThumbnail) {
    hoverThumbnail.pause();
    hoverThumbnail.removeAttribute('src');
    hoverThumbnail.load();
    hoverThumbnail.remove();
    hoverThumbnail = undefined;
  }
}

function paintTile(index) {
  const { w, h } = rects[index];
  if (!w || !h) return;
  const preview = buttons[index].querySelector('canvas');
  if (preview.width !== w || preview.height !== h) {
    preview.width = w;
    preview.height = h;
  }
  const source = atlas.readyState >= 2 ? atlas : poster;
  drawTile(preview.getContext('2d'), source, index, 0, 0, w, h, true);
}
function frame() {
  paint();
  atlas.requestVideoFrameCallback(frame);
}
if ('requestVideoFrameCallback' in atlas) atlas.requestVideoFrameCallback(frame);
else {
  let lastFrame = -1;
  function tick() {
    if (!atlas.paused && lastFrame !== atlas.currentTime) { paint(); lastFrame = atlas.currentTime; }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
function zoomGridBlock(index, columns, rows, tileAspect) {
  const clipAspect = clips[index].ratio;
  const aspectError = (width, height) => Math.abs(Math.log(tileAspect * width / height / clipAspect));
  const blockSizes = [[4, 2], [3, 2], [3, 3], [2, 3], [2, 4]];
  const [normalWidth, normalHeight] = blockSizes.reduce((best, size) =>
    aspectError(...size) < aspectError(...best) ? size : best
  );
  let width = normalWidth;
  let height = normalHeight;

  // A larger preview must add both columns and rows, with a comparable crop.
  if (index % 3 === 0 && matchMedia('(any-hover: hover)').matches) {
    let bestError = Math.max(.24, aspectError(width, height) + .1);
    for (let w = normalWidth + 1; w <= Math.min(columns, normalWidth + 2); w++) {
      for (let h = normalHeight + 1; h <= Math.min(rows, normalHeight + 2); h++) {
        const error = aspectError(w, h);
        if (error < bestError) {
          width = w;
          height = h;
          bestError = error;
        }
      }
    }
  }
  const column = Math.max(0, Math.min(columns - width, index % columns - Math.floor((width - 1) / 2)));
  const row = Math.max(0, Math.min(rows - height, Math.floor(index / columns) - Math.floor((height - 1) / 2)));
  return {
    first: row * columns + column,
    last: (row + height - 1) * columns + column + width - 1
  };
}

function layout() {
  const columns = wall.clientWidth < 620 ? 4 : atlasColumns;
  const rowCount = Math.ceil(clips.length / columns);
  if (lastColumns !== columns) {
    lastColumns = columns;
    const rows = document.createDocumentFragment();
    for (let row = 0; row < rowCount; row++) {
      const element = document.createElement('div');
      element.className = 'row';
      const start = Math.round(row * clips.length / rowCount);
      const end = Math.round((row + 1) * clips.length / rowCount);
      element.append(...buttons.slice(start, end));
      rows.append(element);
    }
    tiles.replaceChildren(rows);
  }
  const bounds = wall.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(bounds.width * ratio);
  canvas.height = Math.round(bounds.height * ratio);
  const tileRects = buttons.map(button => button.getBoundingClientRect());
  rects = tileRects.map((r, index) => {
    const button = buttons[index];
    const { first, last } = zoomGridBlock(index, columns, rowCount, r.width / r.height);
    const start = tileRects[first];
    const end = tileRects[last];
    button.style.setProperty('--zoom-width', end.right - start.left + 'px');
    button.style.setProperty('--zoom-height', end.bottom - start.top + 'px');
    button.style.setProperty('--zoom-x', start.left - r.left + 'px');
    button.style.setProperty('--zoom-y', start.top - r.top + 'px');
    const left = Math.round((r.left - bounds.left) * ratio);
    const top = Math.round((r.top - bounds.top) * ratio);
    return { x: left, y: top, w: Math.round((r.right - bounds.left) * ratio) - left, h: Math.round((r.bottom - bounds.top) * ratio) - top };
  });
  paint();
}

function updateMotion() {
  const moving = !paused && !document.hidden;
  const logoSrc = paused || document.hidden ? 'media/logo-still.png' : 'media/logo.gif';
  const logo = byId('logo');
  if (logo.getAttribute('src') !== logoSrc) logo.src = logoSrc;
  if (moving && atlas.paused && !atlasStarting) {
    if (!atlas.hasAttribute('src')) atlas.src = 'media/wall.mp4?v=7';
    atlasStarting = true;
    atlas.play().catch(() => {
      // Keep the poster and hover playback available if the browser blocks the grid.
    }).finally(() => {
      atlasStarting = false;
    });
  } else if (!moving) atlas.pause();
}

function collapseTile() {
  if (active < 0) return;
  const button = buttons[active];
  if (!button.classList.contains('active')) return;
  if (previousPreview >= 0) buttons[previousPreview].classList.remove('receding');
  previousPreview = active;
  paintTile(active);
  wall.classList.remove('playing');
  button.classList.replace('active', 'receding');
}

function leaveTile() {
  clearHover();
  ++revision;
  collapseTile();
  active = -1;
  activeByTap = false;
  player.pause();
  player.remove();
  wall.classList.remove('playing');
  paint();
  updateHint();
}

async function startPlayer(index, thumbnailTime, byTap = false) {
  const version = ++revision;
  const clip = clips[index];
  collapseTile();
  active = index;
  activeByTap = byTap;
  player.pause();
  player.classList.remove('ready');
  player.setAttribute('aria-label', clip.title);
  player.muted = soundMode === 'off';
  const button = buttons[index];
  paintTile(index);
  button.classList.remove('receding');
  button.classList.add('active');
  button.querySelector('.tile-preview').append(player);
  const start = thumbnailTime ?? clip.offset + (atlas.currentTime || 0);
  const reveal = () => {
    if (revision === version) player.classList.add('ready');
  };
  const seek = () => {
    if (revision !== version || !Number.isFinite(player.duration)) return;
    const target = Math.min(start, Math.max(0, player.duration - .2));
    if (Math.abs(player.currentTime - target) > .04 || player.seeking) {
      player.addEventListener('seeked', reveal, { once: true });
      player.currentTime = target;
    } else if (player.readyState >= 2) reveal();
    else player.addEventListener('loadeddata', reveal, { once: true });
  };
  if (player.getAttribute('src') !== clip.src) {
    player.src = clip.src;
    player.addEventListener('loadedmetadata', seek, { once: true });
  } else if (player.readyState > 0) seek();
  else player.addEventListener('loadedmetadata', seek, { once: true });
  try {
    await player.play();
    if (revision !== version) return;
    if (!player.muted) canHear = true;
    updateSound();
  } catch (error) {
    if (revision !== version || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError' && !player.muted) {
      player.muted = true;
      canHear = false;
      soundMode = 'auto';
      updateSound();
      updateHint('Enable sound to listen');
      try { await player.play(); } catch { updateHint('This video couldn’t play.'); }
    } else updateHint('This video couldn’t play.');
  }
}

clips.forEach((clip, index) => {
  const button = document.createElement('button');
  button.className = 'tile';
  button.setAttribute('aria-label', 'Watch ' + clip.title);
  const preview = document.createElement('span');
  preview.className = 'tile-preview';
  preview.setAttribute('aria-hidden', 'true');
  const frame = document.createElement('canvas');
  frame.width = frame.height = 1;
  preview.append(frame);
  button.append(preview);
  preview.addEventListener('transitionend', event => {
    if (event.propertyName === 'width') button.classList.remove('receding');
  });
  button.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    clearHover();
    if (active >= 0) leaveTile();
    hoverIndex = index;
    button.querySelector('.cursor-reveal-trail')?.remove();
    button.append(revealCanvas);
    trackReveal(event);
    revealFrame = requestAnimationFrame(paintReveal);
    paint();
    if (!paused) {
      showSharpThumbnail(index);
      hoverTimer = setTimeout(() => {
        const time = hoverThumbnail?.classList.contains('ready') ? hoverThumbnail.currentTime : undefined;
        clearHover();
        startPlayer(index, time);
      }, hoverDuration);
    }
  });
  button.addEventListener('pointermove', event => {
    if (hoverIndex === index) trackReveal(event);
  });
  button.addEventListener('pointerleave', event => {
    if (event.pointerType === 'touch' || activeByTap) return;
    if (active === index) leaveTile();
    else if (hoverIndex === index) {
      if (!paused) leaveRevealTrail(button);
      clearHover();
      paint();
    }
  });
  button.addEventListener('focus', () => {
    if (button.matches(':focus-visible') && lastPointerType !== 'touch' && !paused) startPlayer(index);
  });
  button.addEventListener('blur', () => {
    if (active === index && !activeByTap) leaveTile();
  });
  button.addEventListener('click', event => {
    if ((event.pointerType || lastPointerType) !== 'touch' || activeByTap) return;
    clearHover();
    startPlayer(index, undefined, true);
  });
  buttons.push(button);
});

document.addEventListener('pointerdown', event => {
  lastPointerType = event.pointerType;
  updateMotion();
}, { passive: true });
document.addEventListener('click', event => {
  if (!activeByTap || buttons[active].contains(event.target)) return;
  leaveTile();
  // A tap on another thumbnail closes the current video before another opens.
  if (event.target.closest('.tile')) event.stopPropagation();
}, { capture: true });
document.addEventListener('keydown', event => {
  lastPointerType = undefined;
  if (event.key === 'Escape' && active >= 0) leaveTile();
});
sound.addEventListener('click', () => {
  const enable = sound.getAttribute('aria-pressed') === 'false';
  soundMode = enable ? 'on' : 'off';
  player.muted = !enable;
  // Safari grants playback to individual media elements. Reuse this player for every clip.
  if (enable && active < 0) {
    player.src = clips[0].src;
    player.play().catch(() => {});
    player.pause();
  }
  updateSound();
  updateHint();
});
player.addEventListener('playing', () => {
  if (active >= 0) wall.classList.add('playing');
});
player.addEventListener('pause', () => {
  if (player.paused) wall.classList.remove('playing');
});
player.addEventListener('error', () => {
  if (active >= 0) updateHint('This video couldn’t load.');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) leaveTile();
  updateMotion();
});
reducedMotion.addEventListener('change', event => {
  paused = event.matches;
  leaveTile();
  updateMotion();
});
poster.onload = paint;
poster.src = 'media/wall.jpg?v=7';
layout();
new ResizeObserver(layout).observe(wall);
updateHint();
updateMotion();
