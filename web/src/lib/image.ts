/**
 * Artwork comes from the phone (a base64 JPEG or PNG) and from iTunes (https). The URL is rebuilt behind a fixed
 * scheme, so nothing else, such as a javascript: URL, ever reaches an <img src>.
 */
export function image(url: unknown): string {
  if (typeof url !== 'string') return ''
  const data = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (data) return `data:image/${data[1] === 'png' ? 'png' : 'jpeg'};base64,${data[2]}`
  if (url.startsWith('https://')) return `https://${url.slice('https://'.length)}`
  return ''
}
