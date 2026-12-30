import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  chooseFrameBucketMs,
  computeFilmstripPlan,
  createFailedMediaTracker,
  createThumbnailLruCache,
  EFFECT_CATALOG,
  EFFECT_THUMB_SVG_ID_PREFIX,
  EFFECT_THUMB_WIDTH_PX,
  getCanvasEffectSpec,
  makeEffectFrameKey,
  shouldPauseThumbnails,
  type TimelineClip,
} from '../../shared/editor';
import { createFrameExtractor } from '../electron/editorThumbs';

const FFMPEG_BIN = [
  path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  path.resolve(__dirname, `../../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  path.resolve(__dirname, `../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
].find((p) => fs.existsSync(p)) ?? path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`);
const HAS_FFMPEG = fs.existsSync(FFMPEG_BIN);

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: 'clip-1',
    trackId: 'track-v1',
    mediaId: 'media-1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 10_000_000,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
    ...overrides,
  };
}

describe('Stage R2 — Memory-only thumbnail LRU cache', () => {
  it('enforces entry cap, byte cap, and LRU recency', () => {
    const cache = createThumbnailLruCache<string>({ maxEntries: 3, maxBytes: 100 });
    cache.set('a', 'aaa', 30);
    cache.set('b', 'bbb', 30);
    cache.set('c', 'ccc', 30);
    assert.equal(cache.stats().entries, 3);
    assert.equal(cache.stats().bytes, 90);

    // Touch 'a' so 'b' becomes least-recently-used
    assert.equal(cache.get('a'), 'aaa');
    cache.set('d', 'ddd', 30);

    assert.equal(cache.has('b'), false);
    assert.equal(cache.has('a'), true);
    assert.equal(cache.has('c'), true);
    assert.equal(cache.has('d'), true);
    assert.equal(cache.stats().evictions, 1);

    // Oversized item is refused without wiping existing cache
    cache.set('huge', 'x'.repeat(200), 200);
    assert.equal(cache.has('huge'), false);
    assert.equal(cache.stats().entries, 3);

    assert.equal(cache.deleteByPrefix('a'), 1);
    assert.equal(cache.has('a'), false);
    cache.clear();
    assert.equal(cache.stats().entries, 0);
    assert.equal(cache.stats().bytes, 0);
  });
});

describe('Stage R2 — Failed media suppression', () => {
  it('marks failure once and suppresses repeat logs/retries until reset', () => {
    const tracker = createFailedMediaTracker();
    assert.equal(tracker.isFailed('m1'), false);
    assert.equal(tracker.markFailed('m1', 'corrupt'), true);
    assert.equal(tracker.markFailed('m1', 'corrupt'), false);
    assert.equal(tracker.isFailed('m1'), true);
    assert.equal(tracker.getReason('m1'), 'corrupt');

    tracker.reset('m1');
    assert.equal(tracker.isFailed('m1'), false);
    assert.equal(tracker.markFailed('m1', 'missing'), true);
  });
});

describe('Stage R2 — Filmstrip bucket planning (trim, split, speed, viewport culling)', () => {
  it('returns only visible slots and maps source timestamps accurately with speed', () => {
    const clip = makeClip({
      sourceInUs: 2_000_000,
      sourceOutUs: 12_000_000, // 10s source
      speedBp: 20000, // 2x -> 5s on timeline
    });
    const slots = computeFilmstripPlan({
      clip,
      mediaDurationUs: 20_000_000,
      clipWidthPx: 400,
      clipLeftPx: 0,
      viewportLeftPx: 0,
      viewportWidthPx: 128,
      pxPerSec: 80,
      tileWidthPx: 64,
      overscanPx: 0,
    });
    assert.equal(slots.length, 2);
    assert.equal(slots[0].slotX, 0);
    assert.equal(slots[1].slotX, 64);
    // At 2x speed, slot 1 is further into source than at 1x speed
    assert.ok(slots[1].sourceTimeUs > slots[0].sourceTimeUs);
    assert.ok(slots[0].sourceTimeUs >= 2_000_000);
    assert.ok(slots[1].sourceTimeUs < 12_000_000);
  });

  it('reuses discrete buckets across small zoom changes', () => {
    const b1 = chooseFrameBucketMs(30, 64);
    const b2 = chooseFrameBucketMs(31, 64);
    assert.equal(b1, b2);
  });

  it('quantizes effect frame keys to 100ms integer buckets', () => {
    assert.equal(makeEffectFrameKey('m1', 1_234_567), makeEffectFrameKey('m1', 1_299_999));
    assert.notEqual(makeEffectFrameKey('m1', 1_234_567), makeEffectFrameKey('m1', 1_300_000));
  });
});

describe('Stage R2 — Pause guards and SVG filter ID isolation', () => {
  it('pauses extraction during Studio record/stream, voiceover, or export', () => {
    assert.equal(shouldPauseThumbnails({}), false);
    assert.equal(shouldPauseThumbnails({ studioRecording: true }), true);
    assert.equal(shouldPauseThumbnails({ studioStreaming: true }), true);
    assert.equal(shouldPauseThumbnails({ voiceoverRecording: true }), true);
    assert.equal(shouldPauseThumbnails({ exporting: true }), true);
  });

  it('uses isolated SVG filter IDs for effect thumbnails that never clash with preview IDs', () => {
    assert.notEqual(EFFECT_THUMB_SVG_ID_PREFIX, 'mystudio-fx');
    for (const item of EFFECT_CATALOG) {
      const preview = getCanvasEffectSpec({ id: item.id, strengthBp: item.defaultStrengthBp }, 1920);
      const thumb = getCanvasEffectSpec(
        { id: item.id, strengthBp: item.defaultStrengthBp },
        EFFECT_THUMB_WIDTH_PX,
        EFFECT_THUMB_SVG_ID_PREFIX
      );
      if (preview.svgFilter && thumb.svgFilter) {
        assert.notEqual(
          preview.svgFilter.id,
          thumb.svgFilter.id,
          `SVG filter ID collision for effect ${item.id}`
        );
        assert.ok(thumb.svgFilter.id.startsWith(EFFECT_THUMB_SVG_ID_PREFIX));
      }
    }
  });
});

describe('Stage R2 — Main-process frame extractor (allowlist, failure suppression, pause, 4K & WebM)', () => {
  it('enforces media allowlist, suppresses repeat failure logs, and honors pause/resume', async () => {
    const warnings: string[] = [];
    const allowedSet = new Set<string>();
    const extractor = createFrameExtractor({
      getFfmpegPath: () => FFMPEG_BIN,
      isAllowedPath: (p) => allowedSet.has(p),
      logWarn: (_scope, msg) => warnings.push(msg),
    });

    // Denied if not in allowlist
    const denied = await extractor.extract({ filePath: 'C:\\secret\\video.mp4', sourceTimeUs: 0 });
    assert.equal(denied.ok, false);
    assert.equal(denied.denied, true);

    // Allowed but missing -> placeholder, warned ONLY ONCE across 3 requests
    const missing = path.join(os.tmpdir(), `mystudio-missing-${Date.now()}.mp4`);
    allowedSet.add(missing);
    const r1 = await extractor.extract({ filePath: missing, sourceTimeUs: 0 });
    const r2 = await extractor.extract({ filePath: missing, sourceTimeUs: 500_000 });
    const r3 = await extractor.extract({ filePath: missing, sourceTimeUs: 1_000_000 });
    assert.equal(r1.placeholder, true);
    assert.equal(r2.placeholder, true);
    assert.equal(r3.placeholder, true);
    assert.equal(warnings.length, 1);

    // Pause returns paused: true without spawning
    extractor.setPaused(true);
    assert.equal(extractor.isPaused(), true);
    const pausedRes = await extractor.extract({ filePath: missing, sourceTimeUs: 0 });
    assert.equal(pausedRes.ok, false);
    assert.equal(pausedRes.failed, true); // already memoized
    extractor.setPaused(false);
    assert.equal(extractor.isPaused(), false);
  });

  it('extracts frames from a real 4K MP4 and a real WebM source and reports timing/memory', { skip: !HAS_FFMPEG }, async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-r2-bench-'));
    const mp4_4k = path.join(tmpDir, 'test_4k.mp4');
    const webm_long = path.join(tmpDir, 'test_studio_long.webm');

    try {
      // Generate a real 4K (3840x2160) 4s MP4 test source (ultrafast? no, LGPL libopenh264/mpeg4!)
      execFileSync(
        FFMPEG_BIN,
        [
          '-y',
          '-f', 'lavfi',
          '-i', 'testsrc2=size=3840x2160:rate=10:duration=4',
          '-c:v', 'mpeg4',
          '-q:v', '8',
          mp4_4k,
        ],
        { stdio: 'ignore', windowsHide: true }
      );

      // Generate a real 20s WebM VP8 source (simulating a Studio recording)
      execFileSync(
        FFMPEG_BIN,
        [
          '-y',
          '-f', 'lavfi',
          '-i', 'testsrc2=size=640x360:rate=15:duration=20',
          '-c:v', 'libvpx',
          '-b:v', '400k',
          '-deadline', 'realtime',
          '-cpu-used', '8',
          webm_long,
        ],
        { stdio: 'ignore', windowsHide: true }
      );

      const allowed = new Set([mp4_4k, webm_long]);
      const extractor = createFrameExtractor({
        getFfmpegPath: () => FFMPEG_BIN,
        isAllowedPath: (p) => allowed.has(p),
        maxConcurrent: 2,
      });

      // Pause test against valid file
      extractor.setPaused(true);
      const pRes = await extractor.extract({ filePath: mp4_4k, sourceTimeUs: 0 });
      assert.equal(pRes.ok, false);
      assert.equal(pRes.paused, true);
      extractor.setPaused(false);

      // Benchmark 8 timeline slots on 4K MP4
      const rssBefore4k = process.memoryUsage().rss;
      const t0_4k = Date.now();
      const jobs4k = Array.from({ length: 8 }, (_, i) =>
        extractor.extract({ filePath: mp4_4k, sourceTimeUs: i * 450_000, heightPx: 56 })
      );
      const res4k = await Promise.all(jobs4k);
      const elapsed4k = Date.now() - t0_4k;
      const rssDelta4kMb = (process.memoryUsage().rss - rssBefore4k) / (1024 * 1024);

      for (const r of res4k) {
        assert.equal(r.ok, true, r.error);
        assert.ok(r.dataUrl?.startsWith('data:image/jpeg;base64,'));
      }

      // Benchmark 8 timeline slots on 20s WebM
      const rssBeforeWebm = process.memoryUsage().rss;
      const t0_webm = Date.now();
      const jobsWebm = Array.from({ length: 8 }, (_, i) =>
        extractor.extract({ filePath: webm_long, sourceTimeUs: i * 2_500_000, heightPx: 56 })
      );
      const resWebm = await Promise.all(jobsWebm);
      const elapsedWebm = Date.now() - t0_webm;
      const rssDeltaWebmMb = (process.memoryUsage().rss - rssBeforeWebm) / (1024 * 1024);

      for (const r of resWebm) {
        assert.equal(r.ok, true, r.error);
        assert.ok(r.dataUrl?.startsWith('data:image/jpeg;base64,'));
      }

      const avgBytes4k = Math.round(res4k.reduce((s, r) => s + (r.byteSize ?? 0), 0) / res4k.length);
      const avgBytesWebm = Math.round(resWebm.reduce((s, r) => s + (r.byteSize ?? 0), 0) / resWebm.length);
      console.log(
        `[R2 Bench] 4K MP4 (8 frames): ${elapsed4k}ms, avg ${avgBytes4k} B/frame, RSS delta ${rssDelta4kMb.toFixed(1)} MB`
      );
      console.log(
        `[R2 Bench] 20s WebM (8 frames): ${elapsedWebm}ms, avg ${avgBytesWebm} B/frame, RSS delta ${rssDeltaWebmMb.toFixed(1)} MB`
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
