import jsQR from "jsqr";

// Large phone photos often decode only after downscaling, so more than one size is tried.
export const DECODE_EDGES = [1600, 1000, 600];

const MAX_CODES_PER_IMAGE = 5;

// jsQR often finds nothing when two codes share a frame, so overlapping parts are searched too.
// Each entry is left, top, width and height as fractions of the image.
const SEARCH_REGIONS: Array<[number, number, number, number]> = [
  [0, 0, 1, 1],
  [0, 0, 0.6, 1],
  [0.4, 0, 0.6, 1],
  [0, 0, 1, 0.6],
  [0, 0.4, 1, 0.6],
  [0, 0, 0.6, 0.6],
  [0.4, 0, 0.6, 0.6],
  [0, 0.4, 0.6, 0.6],
  [0.4, 0.4, 0.6, 0.6],
];

/**
 * jsQR reports one code per pass, so each hit is painted over before looking again.
 * The pixel buffer is modified.
 */
export function findAllQr(pixels: Uint8ClampedArray, width: number, height: number): string[] {
  const found: string[] = [];
  for (const [x0, y0, w, h] of SEARCH_REGIONS) {
    const offsetX = Math.floor(x0 * width);
    const offsetY = Math.floor(y0 * height);
    const regionWidth = Math.floor(w * width);
    const regionHeight = Math.floor(h * height);
    while (found.length < MAX_CODES_PER_IMAGE) {
      const region = new Uint8ClampedArray(regionWidth * regionHeight * 4);
      for (let y = 0; y < regionHeight; y += 1) {
        const start = ((offsetY + y) * width + offsetX) * 4;
        region.set(pixels.subarray(start, start + regionWidth * 4), y * regionWidth * 4);
      }
      const hit = jsQR(region, regionWidth, regionHeight, { inversionAttempts: "attemptBoth" });
      if (!hit?.data) break;
      if (!found.includes(hit.data)) found.push(hit.data);
      const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } = hit.location;
      const corners = [topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner];
      const left = Math.max(0, offsetX + Math.floor(Math.min(...corners.map((c) => c.x))));
      const right = Math.min(width, offsetX + Math.ceil(Math.max(...corners.map((c) => c.x))));
      const top = Math.max(0, offsetY + Math.floor(Math.min(...corners.map((c) => c.y))));
      const bottom = Math.min(height, offsetY + Math.ceil(Math.max(...corners.map((c) => c.y))));
      // A degenerate location would leave the code in place and repeat it forever.
      if (right <= left || bottom <= top) break;
      for (let y = top; y < bottom; y += 1) {
        pixels.fill(255, (y * width + left) * 4, (y * width + right) * 4);
      }
    }
  }
  return found;
}

function readPixels(source: CanvasImageSource, width: number, height: number, maxEdge: number): ImageData {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas tidak tersedia di browser ini.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** Draws a video frame at the given longest edge and looks for a QR code. */
export function decodeQrFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  maxEdge: number,
): string | null {
  const pixels = readPixels(source, width, height, maxEdge);
  const found = jsQR(pixels.data, pixels.width, pixels.height, {
    inversionAttempts: "attemptBoth",
  });
  return found?.data || null;
}

/** Every code in a picture. The first size that yields anything wins. */
export async function decodeQrCodesFromImage(file: Blob): Promise<string[]> {
  const bitmap = await createImageBitmap(file);
  try {
    for (const edge of DECODE_EDGES) {
      const pixels = readPixels(bitmap, bitmap.width, bitmap.height, edge);
      const codes = findAllQr(pixels.data, pixels.width, pixels.height);
      if (codes.length > 0) return codes;
    }
    return [];
  } finally {
    bitmap.close();
  }
}
