import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decodeQrImage, MAX_QR_IMAGE_BYTES } from "@/lib/telegram/qr-image";

const fixture = () => readFile(path.join(__dirname, "fixtures", "qr-link.png"));

describe("server-side QR photo decoding", () => {
  it("reads the link from a QR picture", async () => {
    expect(await decodeQrImage(await fixture())).toEqual(["https://guardian.example/qr-test"]);
  });

  it("reads a QR in a large, rotated phone-style JPEG", async () => {
    const big = await sharp(await fixture()).resize(3000, 3000, { kernel: "nearest" }).extend({ top: 400, bottom: 400, left: 400, right: 400, background: "#ffffff" })
      .jpeg({ quality: 80 }).withMetadata({ orientation: 6 }).toBuffer();
    expect(await decodeQrImage(big)).toEqual(["https://guardian.example/qr-test"]);
  });

  it("returns nothing for a picture without a QR code and rejects non-images", async () => {
    const blank = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#ffffff" } }).png().toBuffer();
    expect(await decodeQrImage(blank)).toEqual([]);
    await expect(decodeQrImage(Buffer.from("not an image"))).rejects.toThrow();
  });

  it("refuses oversized input before decoding", async () => {
    await expect(decodeQrImage(Buffer.alloc(MAX_QR_IMAGE_BYTES + 1))).rejects.toThrow(/terlalu besar/);
  });
});
