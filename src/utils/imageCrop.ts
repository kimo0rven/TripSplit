/**
 * Pure geometry helpers for interactive image cropping with zoom & pan.
 *
 * Kept free of React/Expo imports so every edge case (free vs. square, 8
 * handles, portrait/landscape, zoomed pan clamping, and pixel coordinate
 * conversion) can be verified directly with `node --test`.
 */

export interface Size {
  width: number;
  height: number;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PanOffset {
  x: number;
  y: number;
}

export interface PixelCrop {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

export type AspectMode = 'free' | 'square';
export type CropHandle = 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r';

export const MIN_CROP_PX = 48;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

/**
 * Fits an image's natural dimensions inside `maxW × maxH` while preserving
 * its exact aspect ratio so stage pixels map 1:1 to image content.
 */
export function computeStageSize(
  natural: Size | null,
  maxW: number,
  maxH: number,
  minSide = MIN_CROP_PX,
): Size {
  const safeMaxW = Math.max(minSide, maxW);
  const safeMaxH = Math.max(minSide, maxH);
  if (!natural || natural.width <= 0 || natural.height <= 0) {
    const side = Math.min(safeMaxW, safeMaxH);
    return { width: side, height: side };
  }
  const scale = Math.min(safeMaxW / natural.width, safeMaxH / natural.height);
  return {
    width: Math.max(minSide, Math.round(natural.width * scale)),
    height: Math.max(minSide, Math.round(natural.height * scale)),
  };
}

/** Keeps a zoomed image covering the stage with no empty borders exposed. */
export function clampPan(
  pan: PanOffset,
  zoom: number,
  stageW: number,
  stageH: number,
): PanOffset {
  const safeZoom = Math.max(MIN_ZOOM, zoom);
  const maxX = Math.max(0, (stageW * (safeZoom - 1)) / 2);
  const maxY = Math.max(0, (stageH * (safeZoom - 1)) / 2);
  return {
    x: clamp(pan.x, -maxX, maxX) || 0,
    y: clamp(pan.y, -maxY, maxY) || 0,
  };
}

/** Builds a clean starting crop box inside `stageW × stageH`. */
export function makeInitialCrop(
  stageW: number,
  stageH: number,
  mode: AspectMode,
  minSide = MIN_CROP_PX,
): CropRect {
  const effMinW = Math.min(minSide, stageW);
  const effMinH = Math.min(minSide, stageH);

  if (mode === 'square') {
    const side = Math.min(stageW, stageH, Math.max(Math.min(effMinW, effMinH), Math.min(stageW, stageH) * 0.84));
    return {
      x: (stageW - side) / 2,
      y: (stageH - side) / 2,
      width: side,
      height: side,
    };
  }

  const padX = Math.min(stageW * 0.06, Math.max(0, (stageW - effMinW) / 2));
  const padY = Math.min(stageH * 0.06, Math.max(0, (stageH - effMinH) / 2));
  return {
    x: padX,
    y: padY,
    width: Math.max(effMinW, stageW - padX * 2),
    height: Math.max(effMinH, stageH - padY * 2),
  };
}

/** Guarantees a crop rectangle always stays strictly inside `[0, stageW] × [0, stageH]`. */
export function clampCropRect(
  crop: CropRect,
  stageW: number,
  stageH: number,
  minSide = MIN_CROP_PX,
): CropRect {
  const minW = Math.min(minSide, stageW);
  const minH = Math.min(minSide, stageH);
  const width = clamp(crop.width, minW, stageW);
  const height = clamp(crop.height, minH, stageH);
  const x = clamp(crop.x, 0, Math.max(0, stageW - width));
  const y = clamp(crop.y, 0, Math.max(0, stageH - height));
  return { x, y, width, height };
}

/** Resizes a crop rectangle from any of the 4 corners or 4 mid-edges. */
export function resizeCropRect(
  start: CropRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  stageW: number,
  stageH: number,
  mode: AspectMode,
  minSide = MIN_CROP_PX,
): CropRect {
  const minW = Math.min(minSide, stageW);
  const minH = Math.min(minSide, stageH);
  const minSquare = Math.min(minW, minH);

  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;

  const affectsLeft = handle === 'tl' || handle === 'bl' || handle === 'l';
  const affectsRight = handle === 'tr' || handle === 'br' || handle === 'r';
  const affectsTop = handle === 'tl' || handle === 'tr' || handle === 't';
  const affectsBottom = handle === 'bl' || handle === 'br' || handle === 'b';

  if (affectsLeft) left = clamp(start.x + dx, 0, right - minW);
  if (affectsRight) right = clamp(start.x + start.width + dx, left + minW, stageW);
  if (affectsTop) top = clamp(start.y + dy, 0, bottom - minH);
  if (affectsBottom) bottom = clamp(start.y + start.height + dy, top + minH, stageH);

  if (mode === 'square') {
    const centerX = (start.x + start.x + start.width) / 2;
    const centerY = (start.y + start.y + start.height) / 2;

    if (handle === 'l' || handle === 'r') {
      let side = clamp(right - left, minSquare, Math.min(stageW, stageH));
      if (handle === 'l') {
        side = Math.min(side, right);
        left = right - side;
      } else {
        side = Math.min(side, stageW - left);
        right = left + side;
      }
      top = clamp(centerY - side / 2, 0, Math.max(0, stageH - side));
      bottom = top + side;
    } else if (handle === 't' || handle === 'b') {
      let side = clamp(bottom - top, minSquare, Math.min(stageW, stageH));
      if (handle === 't') {
        side = Math.min(side, bottom);
        top = bottom - side;
      } else {
        side = Math.min(side, stageH - top);
        bottom = top + side;
      }
      left = clamp(centerX - side / 2, 0, Math.max(0, stageW - side));
      right = left + side;
    } else {
      const rawW = right - left;
      const rawH = bottom - top;
      let side = Math.max(minSquare, Math.min(rawW, rawH));

      if (handle === 'tl') {
        side = Math.min(side, right, bottom);
        left = right - side;
        top = bottom - side;
      } else if (handle === 'tr') {
        side = Math.min(side, stageW - left, bottom);
        right = left + side;
        top = bottom - side;
      } else if (handle === 'bl') {
        side = Math.min(side, right, stageH - top);
        left = right - side;
        bottom = top + side;
      } else {
        side = Math.min(side, stageW - left, stageH - top);
        right = left + side;
        bottom = top + side;
      }
    }
  }

  return clampCropRect(
    {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    },
    stageW,
    stageH,
    minSide,
  );
}

/**
 * Converts a crop box in stage coordinates (with center-scaled `zoom` and
 * screen-pixel `pan`) into exact pixel bounds on the oriented source image.
 *
 * Clamps both left/right and top/bottom edges independently before computing
 * width/height so boundary clamping never shifts the opposite edge.
 */
export function computePixelCrop(
  crop: CropRect,
  stage: Size,
  zoom: number,
  pan: PanOffset,
  natural: Size,
): PixelCrop {
  const natW = Math.max(1, Math.round(natural.width));
  const natH = Math.max(1, Math.round(natural.height));
  const safeZoom = Math.max(MIN_ZOOM, zoom);
  const safeCrop = clampCropRect(crop, stage.width, stage.height, 1);

  const imgW = stage.width * safeZoom;
  const imgH = stage.height * safeZoom;
  const imgLeft = (stage.width - imgW) / 2 + pan.x;
  const imgTop = (stage.height - imgH) / 2 + pan.y;

  // Match `contentFit="contain"` inside the scaled `stage.width × stage.height` box.
  const fitScale = Math.min(imgW / natW, imgH / natH);
  const contentW = natW * fitScale;
  const contentH = natH * fitScale;
  const contentLeft = imgLeft + (imgW - contentW) / 2;
  const contentTop = imgTop + (imgH - contentH) / 2;

  const left = clamp(Math.round(((safeCrop.x - contentLeft) / contentW) * natW), 0, natW - 1);
  const top = clamp(Math.round(((safeCrop.y - contentTop) / contentH) * natH), 0, natH - 1);
  const right = clamp(
    Math.round(((safeCrop.x + safeCrop.width - contentLeft) / contentW) * natW),
    left + 1,
    natW,
  );
  const bottom = clamp(
    Math.round(((safeCrop.y + safeCrop.height - contentTop) / contentH) * natH),
    top + 1,
    natH,
  );

  return {
    originX: left,
    originY: top,
    width: right - left,
    height: bottom - top,
  };
}
