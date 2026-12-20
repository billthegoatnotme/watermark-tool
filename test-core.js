// Run: node test-core.js   (plain assertions, no framework)
const assert = require('node:assert/strict');
const core = require('./watermark-core.js');

let count = 0;
function test(name, body) { body(); count += 1; console.log('ok  ' + name); }

test('schedule is deterministic for a seed and differs between seeds', () => {
  const a = JSON.stringify(core.buildSchedule(60, 4, 7));
  assert.equal(a, JSON.stringify(core.buildSchedule(60, 4, 7)));
  assert.notEqual(a, JSON.stringify(core.buildSchedule(60, 4, 8)));
});

test('every copy starts at 0, jumps every 2.5 to 5 s, never to the place it holds, and outlasts the video', () => {
  for (const seed of [1, 2, 3, 99, 12345]) {
    for (const copy of core.buildSchedule(47, 4, seed)) {
      assert.equal(copy.moves[0].t, 0);
      for (let i = 1; i < copy.moves.length; i += 1) {
        const gap = copy.moves[i].t - copy.moves[i - 1].t;
        assert.ok(gap >= 2.5 - 1e-9 && gap <= 5 + 1e-9, 'gap ' + gap);
        assert.notEqual(copy.moves[i].slot, copy.moves[i - 1].slot);
      }
      assert.ok(copy.moves.at(-1).t >= 47);
    }
  }
});

test('copies map to the bands, spread down the frame', () => {
  assert.deepEqual(core.buildSchedule(10, 1, 1).map(c => c.band), [1]);
  assert.deepEqual(core.buildSchedule(10, 2, 1).map(c => c.band), [0, 3]);
  assert.deepEqual(core.buildSchedule(10, 3, 1).map(c => c.band), [0, 2, 3]);
  assert.deepEqual(core.buildSchedule(10, 4, 1).map(c => c.band), [0, 1, 2, 3]);
  assert.deepEqual(core.buildSchedule(10, 9, 1).map(c => c.band), [0, 1, 2, 3]);
});

test('markAt finds the move in force and fades in over 160 ms from half', () => {
  const copy = {band: 2, moves: [{t: 0, slot: 1}, {t: 3, slot: 3}, {t: 7, slot: 0}]};
  assert.equal(core.markAt(copy, 0).slot, 1);
  assert.equal(core.markAt(copy, 2.99).slot, 1);
  assert.equal(core.markAt(copy, 3).slot, 3);
  assert.equal(core.markAt(copy, 100).slot, 0);
  assert.equal(core.markAt(copy, 3).fade, .5);
  assert.ok(Math.abs(core.markAt(copy, 3.08).fade - .75) < 1e-9);
  assert.equal(core.markAt(copy, 3.16).fade, 1);
  const place = core.markAt(copy, 4);
  assert.deepEqual([place.x, place.y], core.MARK_SLOTS[2][3]);
});

test('output sizes', () => {
  assert.deepEqual(core.outputSize('vertical', 3840, 2160), {width: 1080, height: 1920});
  assert.deepEqual(core.outputSize('landscape', 1080, 1920), {width: 1920, height: 1080});
  assert.deepEqual(core.outputSize('same', 3840, 2160), {width: 1920, height: 1080});
  assert.deepEqual(core.outputSize('same', 2160, 3840), {width: 1080, height: 1920});
  assert.deepEqual(core.outputSize('same', 1440, 1080), {width: 1440, height: 1080});
  assert.deepEqual(core.outputSize('same', 1921, 1081), {width: 1920, height: 1080});
});

test('layout: a 4:3 clip in a vertical frame', () => {
  const blur = core.layoutPicture('blur', 1920, 1440, 1080, 1920);
  assert.equal(blur.width, 1080); assert.equal(blur.height, 810); assert.equal(blur.y, 555);
  assert.equal(blur.backdrop, true); assert.equal(blur.bars, false);
  const bars = core.layoutPicture('bars', 1920, 1440, 1080, 1920);
  assert.equal(bars.bars, true); assert.equal(bars.backdrop, false);
  const fill = core.layoutPicture('fill', 1920, 1440, 1080, 1920);
  assert.equal(fill.height, 1920); assert.ok(fill.width > 1080); assert.ok(fill.x < 0);
  assert.equal(fill.backdrop, false); assert.equal(fill.bars, false);
});

test('layout: a matching shape needs no backdrop or bars', () => {
  const same = core.layoutPicture('blur', 1080, 1920, 1080, 1920);
  assert.equal(same.backdrop, false); assert.equal(same.bars, false);
  assert.equal(core.needsFit('same', 1920, 1440), false);
  assert.equal(core.needsFit('vertical', 1080, 1920), false);
  assert.equal(core.needsFit('vertical', 1920, 1080), true);
  assert.equal(core.needsFit('landscape', 1920, 1440), true);
});

test('font sizes follow the shorter side', () => {
  const vertical = core.fontSizes(1080, 1920, 100);
  assert.equal(vertical.name, 36.7);
  assert.ok(Math.abs(vertical.second - 24.2) < .1);
  assert.deepEqual(core.fontSizes(1920, 1080, 100), vertical);
  assert.equal(core.fontSizes(1080, 1920, 150).name, 55.1);
});

const frame = {x: 0, y: 0, width: 1080, height: 1920};
test('the mark centre stays inside its region, text block and all', () => {
  const wide = core.markCentre(.21, .30, frame, 600, 80);
  assert.ok(wide.x - 300 >= 0 && wide.x + 300 <= 1080);
  assert.equal(wide.y, 576);
  assert.deepEqual(core.markCentre(.5, .5, frame, 300, 80), {x: 540, y: 960});
  const right = core.markCentre(.74, .33, frame, 600, 80);
  assert.ok(right.x + 300 <= 1080);
  assert.equal(core.markCentre(.2, .2, {x: 0, y: 0, width: 100, height: 100}, 400, 40).x, 50);
  const low = core.markCentre(.5, .99, frame, 300, 80);
  assert.ok(low.y + 40 <= 1920);
  const high = core.markCentre(.5, .0, frame, 300, 80);
  assert.ok(high.y - 40 >= 0);
});

test('a region away from the origin moves the mark with it and keeps it inside', () => {
  const band = {x: 0, y: 555, width: 1080, height: 810};
  for (const [x, y] of [].concat(...core.MARK_SLOTS)) {
    const c = core.markCentre(x, y, band, 330, 70);
    assert.ok(c.y - 35 >= band.y && c.y + 35 <= band.y + band.height, 'y ' + c.y);
    assert.ok(c.x - 165 >= 0 && c.x + 165 <= 1080, 'x ' + c.x);
  }
  const narrow = {x: 370, y: 555, width: 340, height: 810};
  for (const [x, y] of [].concat(...core.MARK_SLOTS)) {
    const c = core.markCentre(x, y, narrow, 300, 70);
    assert.ok(c.x - 150 >= narrow.x - 1 && c.x + 150 <= narrow.x + narrow.width + 1, 'narrow x ' + c.x);
  }
});

test('fitScale shrinks writing that is wider than the region and never grows it', () => {
  assert.equal(core.fitScale(300, 1080), 1);
  assert.ok(Math.abs(core.fitScale(400, 340) - .799) < .001);
  assert.equal(core.fitScale(400, 40), .4);
  assert.equal(core.fitScale(0, 100), 1);
});

function frameData(width, height, lit) {   // lit(x, y) -> true paints a bright pixel
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 4, v = lit(x, y) ? 180 : 3;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return data;
}

test('detectContent finds black bars above and below', () => {
  const box = core.detectContent([frameData(100, 200, (x, y) => y >= 60 && y < 140)], 100, 200);
  assert.equal(box.borders, true);
  assert.equal(box.top, .3); assert.equal(box.bottom, .7); assert.equal(box.left, 0); assert.equal(box.right, 1);
});

test('detectContent finds pillars at the sides', () => {
  const box = core.detectContent([frameData(200, 100, x => x >= 70 && x < 130)], 200, 100);
  assert.equal(box.borders, true);
  assert.equal(box.left, .35); assert.equal(box.right, .65); assert.equal(box.top, 0); assert.equal(box.bottom, 1);
});

test('detectContent takes the union of frames, so a dark moment does not shrink the picture', () => {
  const top = frameData(100, 100, (x, y) => y >= 20 && y < 50);
  const bottom = frameData(100, 100, (x, y) => y >= 50 && y < 80);
  const box = core.detectContent([top, bottom], 100, 100);
  assert.equal(box.top, .2); assert.equal(box.bottom, .8);
});

test('detectContent reports no borders for a full picture, a black video, a speck, and bad input', () => {
  assert.equal(core.detectContent([frameData(50, 50, () => true)], 50, 50).borders, false);
  assert.equal(core.detectContent([frameData(50, 50, () => false)], 50, 50).borders, false);
  const speck = core.detectContent([frameData(100, 100, (x, y) => x > 48 && x < 52 && y > 48 && y < 52)], 100, 100);
  assert.deepEqual([speck.left, speck.right, speck.borders], [0, 1, false]);   // too small to trust: whole frame
  assert.equal(core.detectContent([], 10, 10).borders, false);
  assert.equal(core.detectContent(null, 0, 0).borders, false);
});

test('detectContent ignores compression noise in the bars', () => {
  const noisy = new Uint8ClampedArray(100 * 100 * 4);
  for (let y = 0; y < 100; y += 1) for (let x = 0; x < 100; x += 1) {
    const i = (y * 100 + x) * 4, inside = y >= 25 && y < 75;
    const v = inside ? 150 : 6 + ((x * 7 + y * 13) % 12);   // bars wobble between 6 and 17
    noisy[i] = noisy[i + 1] = noisy[i + 2] = v; noisy[i + 3] = 255;
  }
  const box = core.detectContent([noisy], 100, 100);
  assert.equal(box.top, .25); assert.equal(box.bottom, .75);
});

test('markRegion keeps marks on the picture, not on the bars or blur the tool adds', () => {
  const blur = core.layoutPicture('blur', 1920, 1440, 1080, 1920);          // 1080 x 810, y 555
  const region = core.markRegion('picture', null, blur, 1080, 1920);
  assert.deepEqual([region.x, region.y, region.width, region.height, region.restricted], [0, 555, 1080, 810, true]);
  const whole = core.markRegion('frame', null, blur, 1080, 1920);
  assert.deepEqual([whole.x, whole.y, whole.width, whole.height, whole.restricted], [0, 0, 1080, 1920, false]);
  const exact = core.layoutPicture('blur', 1080, 1920, 1080, 1920);
  assert.equal(core.markRegion('picture', null, exact, 1080, 1920).restricted, false);
});

test('markRegion also skips black borders inside the video, mapped through the layout', () => {
  // a 1440 x 1080 clip with a 340-wide picture in the middle (pillars baked in), made vertical with blurred edges
  const picture = core.layoutPicture('blur', 1440, 1080, 1080, 1920);       // 1080 x 810 at y 555
  const content = {left: .3, right: .7, top: 0, bottom: 1, borders: true};
  const region = core.markRegion('picture', content, picture, 1080, 1920);
  assert.equal(region.x, 324); assert.equal(region.width, 432); assert.equal(region.y, 555); assert.equal(region.height, 810);
});

test('markRegion with fill crops: the region is the part of the picture still in the frame', () => {
  const picture = core.layoutPicture('fill', 1920, 1440, 1080, 1920);       // wider than the frame
  const content = {left: 0, right: 1, top: .3, bottom: .7, borders: true};
  const region = core.markRegion('picture', content, picture, 1080, 1920);
  assert.equal(region.x, 0); assert.equal(region.width, 1080);
  assert.ok(Math.abs(region.y - 576) < 1 && Math.abs(region.height - 768) < 1);
});

test('markRegion falls back to the whole frame when the region would be tiny', () => {
  const picture = core.layoutPicture('bars', 1920, 1080, 1080, 1920);
  const tiny = {left: .5, right: .501, top: .5, bottom: .501, borders: true};
  assert.equal(core.markRegion('picture', tiny, picture, 1080, 1920).restricted, false);
});

test('recorder type: mp4 first, then webm, else empty', () => {
  assert.equal(core.pickRecorderType(() => true), 'video/mp4;codecs=avc1.640028,mp4a.40.2');
  assert.equal(core.pickRecorderType(type => type === 'video/mp4'), 'video/mp4');
  assert.equal(core.pickRecorderType(type => type.startsWith('video/webm')), 'video/webm;codecs=vp9,opus');
  assert.equal(core.pickRecorderType(() => false), '');
  assert.equal(core.pickRecorderType(() => { throw new Error('no'); }), '');
  assert.equal(core.extensionFor('video/mp4;codecs=avc1'), 'mp4');
  assert.equal(core.extensionFor('video/webm'), 'webm');
});

test('bitrate scales with size and frame rate and is capped', () => {
  assert.equal(core.videoBitrate(1080, 1920, 30), 10e6);
  assert.equal(core.videoBitrate(1080, 1920, 60), 14e6);
  assert.equal(core.videoBitrate(1920, 1080, 30), 10e6);
  assert.equal(core.videoBitrate(3840, 2160, 60), 20e6);
  assert.equal(core.videoBitrate(320, 240, 30), 2e6);
});

test('clock and file names', () => {
  assert.equal(core.formatClock(0), '0:00');
  assert.equal(core.formatClock(61.9), '1:01');
  assert.equal(core.formatClock(NaN), '0:00');
  assert.equal(core.markedName('GTA GUCCI.MP4', 'video/mp4'), 'GTA GUCCI-marked.mp4');
  assert.equal(core.markedName('IMG_0001.MOV', 'video/webm'), 'IMG_0001-marked.webm');
  assert.equal(core.markedName('', 'video/mp4'), 'video-marked.mp4');
  assert.equal(core.markedName('a/b?c*.mp4', 'video/mp4'), 'abc-marked.mp4');
});

console.log('\n' + count + ' tests passed');
