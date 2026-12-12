/** Only the displayed routing code is copied. Receiver proof stays in memory. */
export async function copySessionCode(code: string): Promise<string> {
  try {
    await navigator.clipboard.writeText(code)
    return 'Code copied.'
  } catch {
    return 'Clipboard unavailable. Enter the code in Studio.'
  }
}
