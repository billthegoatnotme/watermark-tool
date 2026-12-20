/* The pure part of the watermark tool: where the marks sit and jump, how big the output is, how the picture
   is laid out, which recorder format to ask for. No DOM in here, so it runs in Node for the tests.
   The look is the stream's own (playout.html): up to four marks in four bands down the frame, white at 37%,
   a soft shadow, the name over a smaller "@jaylu247", each mark jumping to another place in its band every
   two and a half to five seconds with a quick fade-in. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WatermarkCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // [x, y] as fractions of the frame; one row of four places per band, copied from playout.html.
  const MARK_SLOTS = [
    [[.43, .14], [.57, .19], [.46, .21], [.55, .12]],
    [[.21, .30], [.74, .33], [.29, .38], [.68, .35]],
    [[.73, .49], [.27, .53], [.64, .57], [.33, .60]],
    [[.25, .70], [.66, .72], [.35, .77], [.58, .79]],
  ];
  // Which bands to use when fewer than four copies are asked for (spread down the frame).
  const BANDS_FOR = {1: [1], 2: [0, 3], 3: [0, 2, 3], 4: [0, 1, 2, 3]};

  const DEFAULTS = {
    line1: '@jasonandlucia247', line2: '@jaylu247',
    copies: 4, opacity: 37, size: 100, fps: 30,
    shape: 'same', fit: 'blur', float: 'picture',
  };
  const JUMP_MIN = 2.5, JUMP_MAX = 5, FADE_SECONDS = .16, FADE_FROM = .5;
  const NAME_SIZE = .034;       // the name's font size as a share of the frame's shorter side (36 px on 1080 x 1920)
  const SECOND_LINE = .66;      // "@jaylu247" is this much of the name's size
  const MAX_SIDE = 1920;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }

  function bandsFor(copies) {
    return BANDS_FOR[clamp(Math.round(copies) || 1, 1, 4)];
  }

  /* For each copy, the list of moves {t, slot}: the first at 0, then one every 2.5 to 5 seconds, never to the
     place it already holds. Deterministic for a seed, so the preview and the recording agree. */
  function buildSchedule(duration, copies, seed) {
    const random = mulberry32(seed);
    const end = Math.max(duration || 0, 1) + JUMP_MAX;
    return bandsFor(copies).map(band => {
      const moves = [];
      let slot = -1, t = 0;
      while (t <= end) {
        const choices = [0, 1, 2, 3].filter(candidate => candidate !== slot);
        slot = choices[Math.floor(random() * choices.length)];
        moves.push({t, slot});
        t += JUMP_MIN + random() * (JUMP_MAX - JUMP_MIN);
      }
      return {band, moves};
    });
  }

  /* Where one copy is at video time t: its band, its place, and how far into its fade-in it is (1 = done). */
  function markAt(copy, t) {
    const moves = copy.moves;
    let low = 0, high = moves.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (moves[middle].t <= t) low = middle; else high = middle - 1;
    }
    const move = moves[low];
    const [x, y] = MARK_SLOTS[copy.band][move.slot];
    const since = Math.max(0, t - move.t);
    const fade = since >= FADE_SECONDS ? 1 : FADE_FROM + (1 - FADE_FROM) * (since / FADE_SECONDS);
    return {x, y, fade, slot: move.slot};
  }

  function even(value) { return Math.max(2, Math.round(value / 2) * 2); }

  /* The size of the file we make. "same" keeps the video's own shape, with its longer side at most 1920. */
  function outputSize(shape, sourceWidth, sourceHeight) {
    if (shape === 'vertical') return {width: 1080, height: 1920};
    if (shape === 'landscape') return {width: 1920, height: 1080};
    const scale = Math.min(1, MAX_SIDE / Math.max(sourceWidth, sourceHeight));
    return {width: even(sourceWidth * scale), height: even(sourceHeight * scale)};
  }

  /* Where the picture goes inside the output. fit: "fill" crops to cover, "blur" and "bars" show it whole,
     the first over a blurred copy of itself, the second over black. */
  function layoutPicture(fit, sourceWidth, sourceHeight, outputWidth, outputHeight) {
    const cover = Math.max(outputWidth / sourceWidth, outputHeight / sourceHeight);
    const contain = Math.min(outputWidth / sourceWidth, outputHeight / sourceHeight);
    const scale = fit === 'fill' ? cover : contain;
    const width = sourceWidth * scale, height = sourceHeight * scale;
    const exact = Math.abs(width - outputWidth) < 1.5 && Math.abs(height - outputHeight) < 1.5;
    return {
      x: (outputWidth - width) / 2, y: (outputHeight - height) / 2, width, height,
      backdrop: fit === 'blur' && !exact, bars: fit === 'bars' && !exact,
    };
  }

  /* Whether the chosen shape changes the picture at all (so the fit choice matters). */
  function needsFit(shape, sourceWidth, sourceHeight) {
    if (shape === 'same' || !sourceWidth || !sourceHeight) return false;
    const out = outputSize(shape, sourceWidth, sourceHeight);
    return Math.abs(out.width / out.height - sourceWidth / sourceHeight) > .01;
  }

  function fontSizes(outputWidth, outputHeight, sizePercent) {
    const name = Math.round(NAME_SIZE * Math.min(outputWidth, outputHeight) * (sizePercent / 100) * 10) / 10;
    return {name, second: Math.round(name * SECOND_LINE * 10) / 10, gap: Math.round(name * .14 * 10) / 10};
  }

  /* Black borders baked into the video (a clip with bars already in it). Each sample is the RGBA pixels of one
     small frame. A row or column is picture if, in any sample, at least 2% of its pixels are lit; the borders are
     the dark rows and columns outside the first and last picture ones. Looking at many frames keeps a dark scene
     from being mistaken for a border. Returns fractions of the frame; borders is false when nothing was cut. */
  const LIT = 24, LIT_SHARE = .02, MIN_CONTENT = .3;
  function detectContent(samples, width, height) {
    const whole = {left: 0, top: 0, right: 1, bottom: 1, borders: false};
    if (!samples || !samples.length || !width || !height) return whole;
    const rows = new Float64Array(height), cols = new Float64Array(width);
    for (const data of samples) {
      const rowLit = new Uint32Array(height), colLit = new Uint32Array(width);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4;
          if (.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2] > LIT) { rowLit[y] += 1; colLit[x] += 1; }
        }
      }
      for (let y = 0; y < height; y += 1) rows[y] = Math.max(rows[y], rowLit[y] / width);
      for (let x = 0; x < width; x += 1) cols[x] = Math.max(cols[x], colLit[x] / height);
    }
    let top = 0, bottom = height - 1, left = 0, right = width - 1;
    while (top < bottom && rows[top] < LIT_SHARE) top += 1;
    while (bottom > top && rows[bottom] < LIT_SHARE) bottom -= 1;
    while (left < right && cols[left] < LIT_SHARE) left += 1;
    while (right > left && cols[right] < LIT_SHARE) right -= 1;
    if (rows[top] < LIT_SHARE || cols[left] < LIT_SHARE) return whole;          // nothing lit anywhere: a black video
    const box = {left: left / width, top: top / height, right: (right + 1) / width, bottom: (bottom + 1) / height};
    if (box.right - box.left < MIN_CONTENT || box.bottom - box.top < MIN_CONTENT) return whole;   // too small to trust
    const cut = box.left > .01 || box.top > .01 || box.right < .99 || box.bottom < 1 - .01;
    return cut ? Object.assign(box, {borders: true}) : whole;
  }

  /* The rectangle, in output pixels, the marks may float over. "picture" keeps them on the video itself:
     inside where the picture sits in the output (not on blurred edges or bars the tool adds) and inside any
     black borders already in the video. "frame" lets them go anywhere. */
  function markRegion(mode, content, picture, outputWidth, outputHeight) {
    const whole = {x: 0, y: 0, width: outputWidth, height: outputHeight, restricted: false};
    if (mode !== 'picture' || !picture) return whole;
    let x0 = picture.x, y0 = picture.y, x1 = picture.x + picture.width, y1 = picture.y + picture.height;
    if (content) {
      x0 = picture.x + content.left * picture.width; x1 = picture.x + content.right * picture.width;
      y0 = picture.y + content.top * picture.height; y1 = picture.y + content.bottom * picture.height;
    }
    x0 = clamp(x0, 0, outputWidth); x1 = clamp(x1, 0, outputWidth);
    y0 = clamp(y0, 0, outputHeight); y1 = clamp(y1, 0, outputHeight);
    if (x1 - x0 < 16 || y1 - y0 < 16) return whole;
    const restricted = x0 > .5 || y0 > .5 || x1 < outputWidth - .5 || y1 < outputHeight - .5;
    return {x: x0, y: y0, width: x1 - x0, height: y1 - y0, restricted};
  }

  /* How much to shrink the writing so its widest line fits in the region (1 = no change). */
  function fitScale(widest, regionWidth) {
    if (!widest) return 1;
    return clamp(regionWidth * .94 / widest, .4, 1);
  }

  /* The pixel the mark's centre goes to: the place's x and y as shares of the region, held far enough in
     that the whole text block stays inside it. */
  function markCentre(x, y, region, textWidth, textHeight) {
    const marginX = region.width * .03 + textWidth / 2;
    const marginY = region.height * .02 + (textHeight || 0) / 2;
    const left = clamp(region.width * x, Math.min(marginX, region.width / 2), Math.max(region.width - marginX, region.width / 2));
    const top = clamp(region.height * y, Math.min(marginY, region.height / 2), Math.max(region.height - marginY, region.height / 2));
    return {x: Math.round(region.x + left), y: Math.round(region.y + top)};
  }

  /* The first recorder format the device supports, mp4 first because the Photos app takes it. */
  const RECORDER_TYPES = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1',
    'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm',
  ];
  function pickRecorderType(isSupported) {
    for (const type of RECORDER_TYPES) {
      try { if (isSupported(type)) return type; } catch (error) { /* try the next */ }
    }
    return '';
  }
  function extensionFor(type) { return /mp4/i.test(type || '') ? 'mp4' : 'webm'; }

  /* About 10 Mbit/s for a 1080 x 1920 picture at 30 frames a second, 14 at 60, never over 20. */
  function videoBitrate(width, height, fps) {
    const base = 10e6 * (width * height) / (1080 * 1920);
    return Math.round(clamp(base * (fps >= 50 ? 1.4 : 1), 2e6, 20e6));
  }

  function formatClock(seconds) {
    const whole = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  }

  function markedName(fileName, type) {
    const base = String(fileName || 'video').replace(/\.[^.]*$/, '').replace(/[^\w .-]+/g, '').trim() || 'video';
    return base + '-marked.' + extensionFor(type);
  }

  return {
    MARK_SLOTS, DEFAULTS, JUMP_MIN, JUMP_MAX, FADE_SECONDS, NAME_SIZE, SECOND_LINE, MAX_SIDE,
    mulberry32, bandsFor, buildSchedule, markAt, outputSize, layoutPicture, needsFit, fontSizes,
    detectContent, markRegion, fitScale, markCentre,
    pickRecorderType, extensionFor, videoBitrate, formatClock, markedName,
  };
});
