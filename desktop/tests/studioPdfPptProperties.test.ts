import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppState, PdfSource, PowerPointSource } from '../../shared/types';
import { saveSceneStateToDisk, loadSceneStateFromDisk } from '../electron/sceneStorage';
import {
  clampPdfPage,
  computePdfPageDrawRect,
  shouldRunPptAutoAdvance,
} from '../renderer/src/utils/studioProperties';

function makePdf(overrides: Partial<PdfSource> = {}): PdfSource {
  return {
    id: 'pdf-1',
    type: 'pdf',
    name: 'Lesson.pdf',
    file: 'C:/tmp/Lesson.pdf',
    currentPage: 2,
    totalPages: 12,
    visible: true,
    locked: false,
    zIndex: 0,
    opacity: 1,
    transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
    ...overrides,
  };
}

function makePpt(overrides: Partial<PowerPointSource> = {}): PowerPointSource {
  return {
    id: 'ppt-1',
    type: 'powerpoint',
    name: 'Deck.pptx',
    file: 'C:/tmp/Deck.pptx',
    visible: true,
    locked: false,
    zIndex: 1,
    opacity: 1,
    transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
    ...overrides,
  };
}

describe('Studio Stage 4B — PDF and PowerPoint properties', () => {
  it('clamps PDF page navigation cleanly within [1, totalPages]', () => {
    assert.equal(clampPdfPage(0, 12), 1);
    assert.equal(clampPdfPage(-5, 12), 1);
    assert.equal(clampPdfPage(5, 12), 5);
    assert.equal(clampPdfPage(99, 12), 12);
    assert.equal(clampPdfPage(3, 0), 1);
  });

  it('computes PDF page draw rect for Page, Width, and Fill modes with zoom & 90° rotation', () => {
    const pageFit = computePdfPageDrawRect(600, 800, 1280, 720, 'page', 1, 0);
    assert.ok(pageFit.drawW <= 1280.01 && pageFit.drawH <= 720.01);

    const widthFit = computePdfPageDrawRect(600, 800, 1280, 720, 'width', 1, 0);
    assert.ok(Math.abs(widthFit.drawW - 1280) < 0.01);

    const fillFit = computePdfPageDrawRect(600, 800, 1280, 720, 'fill', 1, 0);
    assert.ok(fillFit.drawW >= 1279.99 && fillFit.drawH >= 719.99);

    const zoomed = computePdfPageDrawRect(600, 800, 1280, 720, 'page', 1.5, 0);
    assert.ok(Math.abs(zoomed.drawH - pageFit.drawH * 1.5) < 0.01);

    // Rotating 90° swaps effective page aspect ratio
    const rot90 = computePdfPageDrawRect(600, 800, 1280, 720, 'page', 1, 90);
    assert.ok(rot90.drawW > rot90.drawH, 'rotated portrait page should be landscape fitted');
  });

  it('stops PowerPoint auto-advance timer when source is hidden, removed, or disabled', () => {
    assert.equal(shouldRunPptAutoAdvance(makePpt({ visible: true, pptAutoAdvance: true, pptIntervalSec: 10 })), true);
    assert.equal(shouldRunPptAutoAdvance(makePpt({ visible: false, pptAutoAdvance: true, pptIntervalSec: 10 })), false);
    assert.equal(shouldRunPptAutoAdvance(makePpt({ visible: true, pptAutoAdvance: false, pptIntervalSec: 10 })), false);
    assert.equal(shouldRunPptAutoAdvance(undefined), false);
  });

  it('saves optional PDF and PowerPoint properties cleanly and keeps old presets working', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stage4b-'));
    try {
      const state: AppState = {
        scenes: [{
          id: 'sc-4b',
          name: 'Docs Preset',
          sources: [
            makePdf({
              pdfFit: 'width',
              pdfRotation: 90,
              pdfBackground: 'dark',
              pdfShowPageNumber: true,
              zoom: 1.2,
            }),
            makePpt({
              pptFit: 'fill',
              pptAutoAdvance: true,
              pptIntervalSec: 8,
            }),
          ],
        }],
        activeSceneId: 'sc-4b',
        resolution: '1080p',
        fps: 30,
      };
      assert.equal(saveSceneStateToDisk(tmpDir, state).ok, true);
      const loaded = loadSceneStateFromDisk(tmpDir);
      assert.ok(loaded.state);
      const pdf = loaded.state.scenes[0].sources.find((s: any) => s.id === 'pdf-1') as PdfSource;
      const ppt = loaded.state.scenes[0].sources.find((s: any) => s.id === 'ppt-1') as PowerPointSource;
      assert.equal(pdf.pdfFit, 'width');
      assert.equal(pdf.pdfRotation, 90);
      assert.equal(pdf.pdfBackground, 'dark');
      assert.equal(pdf.pdfShowPageNumber, true);
      assert.equal(ppt.pptFit, 'fill');
      assert.equal(ppt.pptAutoAdvance, true);
      assert.equal(ppt.pptIntervalSec, 8);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('PreviewArea draws PDF background, rotation, fit, page number badge, and PPT auto-advance cleanup', () => {
    const previewPath = path.resolve(__dirname, '../../../../renderer/src/components/preview/PreviewArea.tsx');
    const code = fs.readFileSync(previewPath, 'utf8');

    assert.match(code, /computePdfPageDrawRect/);
    assert.match(code, /pdfBackground/);
    assert.match(code, /pdfShowPageNumber/);
    assert.match(code, /shouldRunPptAutoAdvance/);
    assert.match(code, /clearInterval/);
  });

  it('StudioPropertiesBar shows only supported PDF/PPTX controls (no Go to slide / Slide count / Laser / Draw)', () => {
    const barPath = path.resolve(__dirname, '../../../../renderer/src/components/sources/StudioPropertiesBar.tsx');
    const code = fs.readFileSync(barPath, 'utf8');

    assert.match(code, /Go to page/);
    assert.match(code, /Show page number/);
    assert.match(code, /Auto advance/);
    assert.match(code, /prevPowerPointSlide/);
    assert.match(code, /nextPowerPointSlide/);
    // Unsupported PowerPoint controls and deferred features must NOT appear
    assert.doesNotMatch(code, /Go to slide/);
    assert.doesNotMatch(code, /Slide count/);
    assert.doesNotMatch(code, /Laser pointer/);
    assert.doesNotMatch(code, /Draw on page/);
    assert.doesNotMatch(code, /Change effect/);
  });
});
