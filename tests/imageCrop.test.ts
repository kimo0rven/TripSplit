import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clampCropRect,
  clampPan,
  computePixelCrop,
  computeStageSize,
  makeInitialCrop,
  resizeCropRect,
} from '../src/utils/imageCrop.ts';

describe('imageCrop stage and pan geometry', () => {
  test('computeStageSize preserves portrait and landscape aspect ratios inside bounds', () => {
    assert.deepEqual(computeStageSize({ width: 1080, height: 2400 }, 320, 320), {
      width: 144,
      height: 320,
    });
    assert.deepEqual(computeStageSize({ width: 2000, height: 1000 }, 320, 320), {
      width: 320,
      height: 160,
    });
    assert.deepEqual(computeStageSize(null, 300, 320), { width: 300, height: 300 });
  });

  test('clampPan keeps zoomed image flush to stage edges with no blank gaps', () => {
    assert.deepEqual(clampPan({ x: 50, y: -50 }, 1, 200, 200), { x: 0, y: 0 });
    assert.deepEqual(clampPan({ x: 140, y: -140 }, 2, 200, 200), { x: 100, y: -100 });
    assert.deepEqual(clampPan({ x: 40, y: -30 }, 2, 200, 200), { x: 40, y: -30 });
  });
});

describe('imageCrop free & square resizing with 8 handles', () => {
  test('free mode resizes edges independently without locking aspect ratio', () => {
    const start = { x: 40, y: 40, width: 120, height: 120 };
    const rightPulled = resizeCropRect(start, 'r', 50, 99, 240, 300, 'free');
    assert.deepEqual(rightPulled, { x: 40, y: 40, width: 170, height: 120 });

    const topPulled = resizeCropRect(start, 't', 80, -30, 240, 300, 'free');
    assert.deepEqual(topPulled, { x: 40, y: 10, width: 120, height: 150 });

    const cornerPulled = resizeCropRect(start, 'br', 60, -20, 240, 300, 'free');
    assert.deepEqual(cornerPulled, { x: 40, y: 40, width: 180, height: 100 });
  });

  test('square mode keeps width === height on corners and edges', () => {
    const start = { x: 50, y: 50, width: 100, height: 100 };
    const corner = resizeCropRect(start, 'br', 80, 30, 240, 240, 'square');
    assert.equal(corner.width, corner.height);
    assert.equal(corner.width, 130);

    const edge = resizeCropRect(start, 'r', 40, 0, 240, 240, 'square');
    assert.equal(edge.width, edge.height);
    assert.equal(edge.width, 140);
  });

  test('clampCropRect constrains out-of-bounds rectangles cleanly into a smaller stage', () => {
    assert.deepEqual(clampCropRect({ x: 200, y: 200, width: 180, height: 180 }, 150, 300), {
      x: 0,
      y: 120,
      width: 150,
      height: 180,
    });
  });

  test('makeInitialCrop defaults to generous free frame inside stage', () => {
    const free = makeInitialCrop(200, 300, 'free');
    assert.ok(free.width > 160 && free.height > 250);
    const sq = makeInitialCrop(200, 300, 'square');
    assert.equal(sq.width, sq.height);
  });
});

describe('computePixelCrop exact coordinate mapping', () => {
  test('maps full stage at 1x zoom to full natural image', () => {
    const stage = { width: 150, height: 300 };
    const natural = { width: 1080, height: 2160 };
    assert.deepEqual(
      computePixelCrop({ x: 0, y: 0, width: 150, height: 300 }, stage, 1, { x: 0, y: 0 }, natural),
      { originX: 0, originY: 0, width: 1080, height: 2160 },
    );
  });

  test('maps 2x zoomed & panned bottom-right quadrant to exact natural pixels', () => {
    const stage = { width: 200, height: 200 };
    const natural = { width: 1000, height: 1000 };
    // Pan (-100, -100) at 2x aligns image right/bottom flush with stage right/bottom.
    assert.deepEqual(
      computePixelCrop(
        { x: 0, y: 0, width: 200, height: 200 },
        stage,
        2,
        { x: -100, y: -100 },
        natural,
      ),
      { originX: 500, originY: 500, width: 500, height: 500 },
    );
  });

  test('maps sub-rectangle inside zoomed & panned portrait QR screenshot accurately', () => {
    const stage = { width: 150, height: 300 };
    const natural = { width: 900, height: 1800 };
    // At 2x zoom: imgW=300, imgH=600. With pan=(0,0): imgLeft=-75, imgTop=-150.
    // Stage center (75, 150) is natural center (450, 900).
    // Crop box (25..125, 50..250) -> relative to (-75,-150) is (100..200 of 300, 200..400 of 600)
    // -> natural (300..600, 600..1200) -> originX=300, originY=600, width=300, height=600.
    assert.deepEqual(
      computePixelCrop(
        { x: 25, y: 50, width: 100, height: 200 },
        stage,
        2,
        { x: 0, y: 0 },
        natural,
      ),
      { originX: 300, originY: 600, width: 300, height: 600 },
    );
  });

  test('clamping left/top boundary never shifts the right/bottom edge on ultra-wide letterboxing', () => {
    // Ultra-tall image forced to stage minWidth=48 so content is pillarboxed inside stage.
    const stage = { width: 100, height: 200 };
    const natural = { width: 100, height: 400 };
    // fitScale = 200/400 = 0.5 -> contentW = 50, contentH = 200, contentLeft = 25, contentTop = 0.
    // Crop from x=0..50 (left half of stage) covers only x=25..50 of content -> left half of image (0..50)!
    assert.deepEqual(
      computePixelCrop({ x: 0, y: 0, width: 50, height: 200 }, stage, 1, { x: 0, y: 0 }, natural),
      { originX: 0, originY: 0, width: 50, height: 400 },
    );
  });
});
