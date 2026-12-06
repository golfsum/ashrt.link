/** Cap the serialized data URI so image-backed records stay small. */
export const MAX_LOGO_DATA_BYTES = 48 * 1024

/** Inspect only supported raster signatures. Never serve SVG or arbitrary HTML as a logo. */
export function readRasterImage(value) {
  if (typeof value !== 'string' || value.length > MAX_LOGO_DATA_BYTES) return null
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match || match[2].length % 4 !== 0) return null
  const type = match[1]
  const bytes = Buffer.from(match[2], 'base64')
  const valid = type === 'png'
    ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : type === 'jpeg'
      ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
  return valid ? { mime: 'image/' + type, bytes } : null
}
