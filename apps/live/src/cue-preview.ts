/** Presentation only: never use the shortened value for playback or persistence. */
export function cuePreview(text: string): string {
  const characters = Array.from(text)
  return characters.length > 80 ? characters.slice(0, 80).join('') + '…' : text
}
