/* A picture of pixel values as the bytes of a PNG, made here from whole numbers alone: the same bytes on every
   device, with no canvas and nothing of the browser's own encoder. The stylesheet draws from it by address. */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: readonly number[]): number => {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const be32 = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const chunk = (kind: string, data: readonly number[]): number[] => {
  const body = [...kind].map((c) => c.charCodeAt(0)).concat(data);
  return [...be32(data.length), ...body, ...be32(crc32(body))];
};
/** The most bytes one stored block of a deflate stream may hold. */
const STORED_MOST = 65535;

/**
 * The PNG of a picture: value 0 is clear, and value v is shown in colours[v - 1] (0xRRGGBB), solid. At most 255
 * colours; a value above their count is clear. The pixels are stored as they are, not packed: a piece of the
 * interface is a few thousand bytes.
 */
export function encodePng(picture: { w: number; h: number; pixels: ArrayLike<number> }, colours: readonly number[]): Uint8Array {
  const { w, h } = picture;
  if (w < 1 || h < 1 || colours.length > 255) throw new RangeError(`no PNG of ${w} by ${h} in ${colours.length} colours`);
  const raw: number[] = [];
  for (let y = 0; y < h; y++) {
    raw.push(0);
    for (let x = 0; x < w; x++) {
      const value = picture.pixels[y * w + x] ?? 0;
      raw.push(value > colours.length ? 0 : value);
    }
  }
  let [a, b] = [1, 0];
  for (const byte of raw) { a = (a + byte) % 65521; b = (b + a) % 65521; }
  const stream = [0x78, 0x01];
  for (let at = 0; at < raw.length; at += STORED_MOST) {
    const part = raw.slice(at, at + STORED_MOST);
    const last = at + STORED_MOST >= raw.length ? 1 : 0;
    stream.push(last, part.length & 255, part.length >>> 8, ~part.length & 255, (~part.length >>> 8) & 255, ...part);
  }
  stream.push(...be32(((b << 16) | a) >>> 0));
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk('IHDR', [...be32(w), ...be32(h), 8, 3, 0, 0, 0]),
    ...chunk('PLTE', [0, 0, 0, ...colours.flatMap((colour) => [(colour >>> 16) & 255, (colour >>> 8) & 255, colour & 255])]),
    ...chunk('tRNS', [0]),
    ...chunk('IDAT', stream),
    ...chunk('IEND', []),
  ]);
}

/** The PNG as an address a stylesheet or an image can draw from: `data:image/png;base64,...`. */
export function pngAddress(picture: { w: number; h: number; pixels: ArrayLike<number> }, colours: readonly number[]): string {
  let binary = '';
  for (const byte of encodePng(picture, colours)) binary += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(binary)}`;
}
