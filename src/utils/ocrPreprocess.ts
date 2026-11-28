/**
 * Offline HTML5 Canvas Image Pre-Processor for Tesseract.js OCR
 *
 * Designed specifically for handheld phone-screen photos & warehouse labels:
 * 1. 2x upscaling for low-res photos (capped safely at MAX_OUTPUT_DIMENSION so high-res
 *    phone photos stay at optimal ~300-400 DPI without blurring or mobile WebView OOM).
 * 2. Luminance grayscale conversion + central-region dark-mode detection
 *    (ignores dark phone bezels around the screen!).
 * 3. Fast O(W*H) integral-image local background subtraction (flat-field illumination
 *    normalization): eliminates BOTH dark phone bezels AND uneven screen glare while
 *    boosting low-contrast gray screen text to crisp, anti-aliased black on pure white.
 * 4. Adaptive local thresholding pass (without harsh bright-pixel cutoffs) as fallback.
 */

export interface PreprocessedOcrImages {
  /** 2x-upscaled (for low-res), bezel-free, glare-free high-contrast grayscale canvas */
  enhanced: HTMLCanvasElement;
  /** 2x-upscaled (for low-res), locally adaptive-thresholded pure black-on-white canvas */
  thresholded: HTMLCanvasElement;
}

const MAX_OUTPUT_DIMENSION = 2400;

async function decodeImageSource(
  source: File | Blob
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(source);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement decoding below
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(source);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image for OCR preprocessing.'));
    };
    img.src = url;
  });
}

/**
 * Processes an uploaded or camera-captured image on an HTML5 Canvas with:
 * - 2x upscaling for low-resolution / cropped photos (clamped at 2400px max side)
 * - Luminance grayscale + center-only dark-mode detection (unaffected by dark phone bezels)
 * - Integral-image local background subtraction (removes bezel & glare, boosts faint gray text)
 * - Adaptive local thresholding fallback
 */
export async function preprocessImageForOcr(
  source: File | Blob
): Promise<PreprocessedOcrImages> {
  const decoded = await decodeImageSource(source);

  try {
    const srcW = Math.max(1, decoded.width);
    const srcH = Math.max(1, decoded.height);
    const maxSrcSide = Math.max(srcW, srcH);

    // Upscale low-res photos by 2x; keep full-res phone photos at optimal OCR resolution
    const scale =
      maxSrcSide * 2 <= MAX_OUTPUT_DIMENSION
        ? 2
        : maxSrcSide > MAX_OUTPUT_DIMENSION
          ? MAX_OUTPUT_DIMENSION / maxSrcSide
          : 1;

    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const totalPixels = width * height;

    const enhanced = document.createElement('canvas');
    enhanced.width = width;
    enhanced.height = height;
    const enhancedCtx = enhanced.getContext('2d', { willReadFrequently: true });
    if (!enhancedCtx) {
      throw new Error('Unable to initialize 2D canvas context for OCR.');
    }

    enhancedCtx.imageSmoothingEnabled = true;
    enhancedCtx.imageSmoothingQuality = 'high';
    decoded.draw(enhancedCtx, width, height);

    const imageData = enhancedCtx.getImageData(0, 0, width, height);
    const data = imageData.data;

    // 1. Convert RGBA -> Luminance Grayscale & measure central screen brightness
    //    (sampling center 50% ignores dark phone bezels surrounding the screen)
    const gray = new Uint8Array(totalPixels);
    const cx1 = Math.floor(width * 0.25);
    const cx2 = Math.ceil(width * 0.75);
    const cy1 = Math.floor(height * 0.25);
    const cy2 = Math.ceil(height * 0.75);
    let centerLumSum = 0;
    let centerCount = 0;

    for (let y = 0; y < height; y += 1) {
      const rowOffset = y * width;
      const inCenterY = y >= cy1 && y < cy2;
      for (let x = 0; x < width; x += 1) {
        const p = rowOffset + x;
        const i = p * 4;
        const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        gray[p] = lum;
        if (inCenterY && x >= cx1 && x < cx2) {
          centerLumSum += lum;
          centerCount += 1;
        }
      }
    }

    // 2. Auto-detect dark-mode phone screens (bright text on dark screen interior)
    const centerMean = centerCount > 0 ? centerLumSum / centerCount : 128;
    if (centerMean < 90) {
      for (let p = 0; p < totalPixels; p += 1) {
        gray[p] = 255 - gray[p];
      }
    }

    // 3. Build integral image (summed-area table) for fast O(W*H) local background estimation
    const stride = width + 1;
    const integral = new Float64Array((width + 1) * (height + 1));

    for (let y = 0; y < height; y += 1) {
      let rowSum = 0;
      const srcRowOffset = y * width;
      const intRowOffset = (y + 1) * stride;
      const prevIntRowOffset = y * stride;

      for (let x = 0; x < width; x += 1) {
        rowSum += gray[srcRowOffset + x];
        integral[intRowOffset + x + 1] = integral[prevIntRowOffset + x + 1] + rowSum;
      }
    }

    // 4. Generate BOTH:
    //    - `enhanced`: local background-subtracted high-contrast grayscale (preserves anti-aliasing,
    //      erases dark phone bezels & screen glare, boosts faint gray text straight to deep black)
    //    - `thresholded`: local adaptive pure black-on-white binarization (no bright-pixel cutoff!)
    const thresholded = document.createElement('canvas');
    thresholded.width = width;
    thresholded.height = height;
    const threshCtx = thresholded.getContext('2d');
    const threshData = threshCtx ? threshCtx.createImageData(width, height) : null;
    const outThresh = threshData ? threshData.data : null;

    const radius = Math.max(14, Math.min(36, Math.round(Math.min(width, height) * 0.02)));

    for (let y = 0; y < height; y += 1) {
      const y1 = Math.max(0, y - radius);
      const y2 = Math.min(height - 1, y + radius);
      const r1 = y1 * stride;
      const r2 = (y2 + 1) * stride;
      const srcRowOffset = y * width;

      for (let x = 0; x < width; x += 1) {
        const x1 = Math.max(0, x - radius);
        const x2 = Math.min(width - 1, x + radius);

        const area = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum =
          integral[r2 + x2 + 1] -
          integral[r1 + x2 + 1] -
          integral[r2 + x1] +
          integral[r1 + x1];
        const localMean = sum / area;

        const diff = localMean - gray[srcRowOffset + x];
        const idx = (srcRowOffset + x) * 4;

        // Smooth local contrast boost: ignore tiny sensor noise (<= 5), boost real text strokes
        const boosted =
          diff <= 5 ? 255 : Math.max(0, Math.min(255, Math.round(255 - (diff - 4) * 6.0)));
        data[idx] = boosted;
        data[idx + 1] = boosted;
        data[idx + 2] = boosted;
        data[idx + 3] = 255;

        if (outThresh) {
          const bw = diff > 10 ? 0 : 255;
          outThresh[idx] = bw;
          outThresh[idx + 1] = bw;
          outThresh[idx + 2] = bw;
          outThresh[idx + 3] = 255;
        }
      }
    }

    enhancedCtx.putImageData(imageData, 0, 0);
    if (threshCtx && threshData) {
      threshCtx.putImageData(threshData, 0, 0);
    }

    return {
      enhanced,
      thresholded: threshCtx && threshData ? thresholded : enhanced,
    };
  } finally {
    decoded.cleanup();
  }
}
