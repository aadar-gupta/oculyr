import typeface from './assets/noto-sans-latin.woff2'

/** Keep the Toolkit's local face off the idle launch path. */
export async function loadLiveFont() {
  const face = new FontFace('Noto Sans', `url(${typeface})`, { weight: '100 900', display: 'swap' })
  document.fonts.add(face)
  await face.load()
}
