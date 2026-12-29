import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addAdjustmentLayer,
  addImportedLut,
  ADJUSTMENT_LAYER_PIPELINE_ORDER,
  buildLut3dFilterSegment,
  createEmptyProject,
  createProjectHistory,
  loadProject,
  packCubeLutTo2DAtlas,
  parseCubeLut,
  removeAdjustmentLayer,
  sampleCubeLutTetrahedral,
  saveProject,
  WEBGL_LUT3D_FRAGMENT_SHADER,
} from '../../shared/editor/index';

function findFfmpegBin(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'resources/ffmpeg/bin/ffmpeg.exe'),
    path.resolve(process.cwd(), 'desktop/resources/ffmpeg/bin/ffmpeg.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function makeWarmTestCube(size = 2): string {
  const lines = [
    'TITLE "Warm Shift Test"',
    `LUT_3D_SIZE ${size}`,
  ];
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const rn = r / (size - 1);
        const gn = g / (size - 1);
        const bn = b / (size - 1);
        // Strong warm shift: boost red, slightly drop blue
        const outR = Math.min(1, rn * 0.8 + 0.2);
        const outG = gn;
        const outB = Math.max(0, bn * 0.6);
        lines.push(`${outR.toFixed(6)} ${outG.toFixed(6)} ${outB.toFixed(6)}`);
      }
    }
  }
  return lines.join('\n') + '\n';
}

describe('Stage 6D — .cube LUT parser, WebGL atlas, adjustment layers & schema v2', () => {
  it('parses valid 3D .cube LUTs and rejects 1D, empty, wrong-count, and bad-size files', () => {
    const parsed = parseCubeLut(makeWarmTestCube(2));
    assert.equal(parsed.title, 'Warm Shift Test');
    assert.equal(parsed.size, 2);
    assert.equal(parsed.data.length, 2 * 2 * 2 * 3);

    assert.throws(() => parseCubeLut(''), /empty/i);
    assert.throws(() => parseCubeLut('LUT_1D_SIZE 16\n'), /1D/i);
    assert.throws(() => parseCubeLut('LUT_3D_SIZE 1\n'), /Invalid LUT_3D_SIZE/i);
    assert.throws(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0\n'), /Expected 8 RGB entries/i);
    assert.throws(() => parseCubeLut('LUT_3D_SIZE 2\nNaN 0 0\n'), /Invalid RGB/i);

    // 0% strength returns untouched input and emits NO FFmpeg filter
    assert.deepEqual(sampleCubeLutTetrahedral(parsed, 0.4, 0.5, 0.6, 0), [0.4, 0.5, 0.6]);
    assert.equal(buildLut3dFilterSegment('C:/luts/test.cube', 0), null);

    // WebGL 2D atlas packing
    const atlas = packCubeLutTo2DAtlas(parsed);
    assert.equal(atlas.width, 4);
    assert.equal(atlas.height, 2);
    assert.equal(atlas.pixels.length, 4 * 2 * 4);
    assert.ok(WEBGL_LUT3D_FRAGMENT_SHADER.includes('sampleLut3D'));

    // Explicit pipeline order
    assert.deepEqual(ADJUSTMENT_LAYER_PIPELINE_ORDER, [
      'clip-effects',
      'transitions',
      'adjustment-layers',
      'titles-and-end-screen',
      'captions',
    ]);
  });

  it('bumps schemaVersion to 2 when adding LUTs or adjustment layers, with 1-step undo/redo and save/reopen', () => {
    let proj = createEmptyProject({ id: 'p-6d', name: 'LUT & Layers' });
    assert.equal(proj.schemaVersion, 1);

    const hist = createProjectHistory(proj);
    const withLut = hist.apply(
      addImportedLut(hist.current(), {
        id: 'lut-1',
        name: 'Warm Cinema',
        filePath: 'C:/userData/LutAssets/warm.cube',
        size: 17,
      })
    );
    assert.equal(withLut.schemaVersion, 2);

    const withLayer = hist.apply(
      addAdjustmentLayer(withLut, {
        id: 'adj-1',
        name: 'Warm Grade',
        timelineStartUs: 0,
        durationUs: 5_000_000,
        lutId: 'lut-1',
        lutStrengthBp: 7500,
      })
    );
    assert.equal(withLayer.adjustmentLayers?.length, 1);

    // Save & reopen round-trip
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-6d-'));
    try {
      const pFile = path.join(tmpDir, 'layers.mystudio.json');
      saveProject(pFile, withLayer);
      const loaded = loadProject(pFile);
      assert.equal(loaded.schemaVersion, 2);
      assert.equal(loaded.luts?.length, 1);
      assert.equal(loaded.adjustmentLayers?.length, 1);
      assert.equal(loaded.adjustmentLayers?.[0].lutStrengthBp, 7500);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // Undo removes adjustment layer in one step
    const undone = hist.undo();
    assert.equal(undone.adjustmentLayers, undefined);
    const afterRemove = removeAdjustmentLayer(withLayer, 'adj-1');
    assert.equal(afterRemove.adjustmentLayers?.length, 0);
  });
});

describe('Stage 6D — Real LGPL FFmpeg lut3d export parity & Unicode Windows paths', () => {
  it('exports .cube LUT from a path with spaces, apostrophes & Hindi, reporting MAE and max error at 50% and 100%', (t) => {
    const ffmpeg = findFfmpegBin();
    if (!ffmpeg) {
      t.skip('Bundled FFmpeg binary not found');
      return;
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-6d-lut-'));
    try {
      const unicodeDir = path.join(tmpDir, "My LUT's हिंदी");
      fs.mkdirSync(unicodeDir, { recursive: true });
      const lutPath = path.join(unicodeDir, "warm's ग्रेड.cube");
      const lutText = makeWarmTestCube(2);
      fs.writeFileSync(lutPath, lutText, 'utf8');
      const parsed = parseCubeLut(lutText);

      // Solid RGB(128, 64, 192) test frame
      const inR = 128;
      const inG = 64;
      const inB = 192;
      const srcPng = path.join(tmpDir, 'src.png');
      execFileSync(
        ffmpeg,
        ['-y', '-f', 'lavfi', '-i', `color=c=0x8040C0:s=16x16:d=1`, '-frames:v', '1', srcPng],
        { stdio: 'ignore' }
      );

      for (const strengthBp of [5000, 10000]) {
        const filterSeg = buildLut3dFilterSegment(lutPath, strengthBp, {
          inputLabel: '0:v',
          outputLabel: 'vout',
        });
        assert.ok(filterSeg);

        const raw = execFileSync(
          ffmpeg,
          [
            '-v', 'error',
            '-i', srcPng,
            '-filter_complex', `${filterSeg};[vout]format=rgb24[rgb]`,
            '-map', '[rgb]',
            '-frames:v', '1',
            '-f', 'rawvideo',
            '-',
          ],
          { maxBuffer: 1024 * 1024 }
        );
        const ffR = raw[0];
        const ffG = raw[1];
        const ffB = raw[2];

        const [expR, expG, expB] = sampleCubeLutTetrahedral(
          parsed,
          inR / 255,
          inG / 255,
          inB / 255,
          strengthBp
        ).map((v) => v * 255);

        const errR = Math.abs(ffR - expR);
        const errG = Math.abs(ffG - expG);
        const errB = Math.abs(ffB - expB);
        const mae = (errR + errG + errB) / 3;
        const maxErr = Math.max(errR, errG, errB);

        console.log(
          `[6D LUT Parity ${strengthBp / 100}%] FFmpeg=(${ffR},${ffG},${ffB}) vs Ref=(${expR.toFixed(1)},${expG.toFixed(1)},${expB.toFixed(1)}) | MAE=${mae.toFixed(2)} | MaxErr=${maxErr.toFixed(2)}`
        );

        assert.ok(mae <= 4, `LUT MAE too high at ${strengthBp / 100}%: ${mae.toFixed(2)}`);
        assert.ok(maxErr <= 6, `LUT MaxErr too high at ${strengthBp / 100}%: ${maxErr.toFixed(2)}`);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
