import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeFilmstripPlan,
  computeFilmstripTileWidthPx,
  createThumbnailLruCache,
  DEFAULT_THUMB_CACHE_MAX_BYTES,
  DEFAULT_THUMB_CACHE_MAX_ENTRIES,
  type TimelineClip,
} from '../../shared/editor';

const TIMELINE_SRC = [
  path.resolve(process.cwd(), 'renderer/src/editor/EditorTimeline.tsx'),
  path.resolve(process.cwd(), 'desktop/renderer/src/editor/EditorTimeline.tsx'),
  path.resolve(__dirname, '../../../../renderer/src/editor/EditorTimeline.tsx'),
].find((p) => fs.existsSync(p))!;

const THUMB_CLIENT_SRC = [
  path.resolve(process.cwd(), 'renderer/src/editor/thumbnailClient.ts'),
  path.resolve(process.cwd(), 'desktop/renderer/src/editor/thumbnailClient.ts'),
  path.resolve(__dirname, '../../../../renderer/src/editor/thumbnailClient.ts'),
].find((p) => fs.existsSync(p))!;

describe('Filmstrip polish — pause/placeholder must never poison failed cache', () => {
  it('thumbnailClient does NOT mark a file failed on placeholder or paused replies', () => {
    const src = fs.readFileSync(THUMB_CLIENT_SRC, 'utf8');
    assert.equal(
      /res\?\.placeholder/.test(src),
      false,
      'thumbnailClient.ts must never mark a file failed solely because res.placeholder is true'
    );
    assert.equal(
      /res\?\.paused/.test(src),
      false,
      'thumbnailClient.ts must never mark a file failed when res.paused is true'
    );
  });

  it('EditorTimeline removes legacy small thumbnail overlay, stripes, and centers-to-top tall headers', () => {
    const src = fs.readFileSync(TIMELINE_SRC, 'utf8');
    assert.equal(
      /repeating-linear-gradient\(135deg/.test(src),
      false,
      'EditorTimeline.tsx must not show diagonal stripes on video clips'
    );
    assert.equal(
      /h-5 w-8 object-cover rounded-sm shrink-0 pointer-events-none/.test(src),
      false,
      'EditorTimeline.tsx must remove the legacy small h-5 w-8 thumbnail sitting over the filmstrip'
    );
    assert.equal(
      /px-2\.5 flex flex-col justify-start/.test(src),
      true,
      'Tall track headers must keep controls grouped at the top (justify-start)'
    );
  });
});

describe('Filmstrip polish — visible-only requests and 112px cache limit on long clips', () => {
  it('requests ONLY visible slots on a 30-minute clip and stays well within 12MB memory cap at 112px', () => {
    const clip: TimelineClip = {
      id: 'long-1',
      trackId: 'track-v1',
      mediaId: 'm-long',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 1_800_000_000, // 30 minutes
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    };
    const tileW = computeFilmstripTileWidthPx(112);
    const slots = computeFilmstripPlan({
      clip,
      mediaDurationUs: 1_800_000_000,
      clipWidthPx: 32_400, // 18 px/sec * 1800 s
      clipLeftPx: 0,
      viewportLeftPx: 5_000,
      viewportWidthPx: 1_200,
      pxPerSec: 18,
      tileWidthPx: tileW,
      overscanPx: 128,
    });
    assert.ok(slots.length > 0 && slots.length <= 16, `Expected small visible slot count, got ${slots.length}`);

    // Simulate filling cache to max entries with ~8KB 112px JPEG frames
    const cache = createThumbnailLruCache<string>({
      maxEntries: DEFAULT_THUMB_CACHE_MAX_ENTRIES,
      maxBytes: DEFAULT_THUMB_CACHE_MAX_BYTES,
    });
    for (let i = 0; i < 250; i++) {
      cache.set(`tl:m:${i * 1000}`, 'x', 8_192);
    }
    const stats = cache.stats();
    assert.equal(stats.entries, DEFAULT_THUMB_CACHE_MAX_ENTRIES);
    assert.ok(stats.bytes <= DEFAULT_THUMB_CACHE_MAX_BYTES);
    assert.equal(stats.evictions, 50);
  });
});
