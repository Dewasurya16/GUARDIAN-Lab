import sharp from "sharp";
import { DECODE_EDGES, findAllQr } from "@/features/qr-phishing/decode-qr";

/** Telegram photos are at most ~1280 px; a document image can be larger, so both a byte and a pixel cap apply. */
export const MAX_QR_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;

/**
 * Server-side counterpart of decodeQrCodesFromImage (the web module decodes in the browser):
 * the same search over several sizes and regions, on RGBA pixels from sharp.
 */
export async function decodeQrImage(bytes: Uint8Array): Promise<string[]> {
  if (bytes.byteLength > MAX_QR_IMAGE_BYTES) throw new Error("Gambar terlalu besar.");
  for (const edge of DECODE_EDGES) {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    const codes = findAllQr(pixels, info.width, info.height);
    if (codes.length > 0) return codes;
  }
  return [];
}
