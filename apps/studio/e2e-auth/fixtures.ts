import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ConnectError, GlassesClient, HandoffClient } from '@oculyr/api-client'
import type { GlassesPairing, PendingHandoff } from '@oculyr/api-client'
import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'

export const liveOptions = {
  projectUrl: 'http://127.0.0.1:55321', publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, allowLocalhost: true,
}
export const test = base.extend<{ privateCaptureGuard: void; liveSession: () => Promise<PendingHandoff>; glassesPairing: () => Promise<GlassesPairing> }>({
  privateCaptureGuard: [async ({ context }, use, info) => {
    const deny = async () => { throw new Error('Private browser capture is prohibited.') }
    const protect = (page: Page) => {
      page.screenshot = deny
      page.pdf = deny
      page.video = () => null
    }
    context.pages().forEach(protect)
    context.on('page', protect)
    context.tracing.start = deny
    context.tracing.startChunk = deny
    info.attach = deny
    await use()
    context.off('page', protect)
  }, { auto: true }],
  liveSession: async ({ browserName }, provide) => {
    if (browserName !== 'chromium' || process.env.OCULYR_AUTH_ARTIFACT_GUARD !== '1'
      || process.env.VITE_SUPABASE_URL !== liveOptions.projectUrl) throw new Error('Protected local receiver fixture required.')
    const pending: PendingHandoff[] = []
    try {
      await provide(async () => {
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const request = await new HandoffClient(liveOptions).start()
            pending.push(request); return request
          } catch (error) {
            // Only a definite pre-creation rate rejection is safe to retry in
            // this test driver. No production operation is replayed.
            if (!(error instanceof ConnectError) || error.kind !== 'rate') throw error
            await new Promise(resolve => setTimeout(resolve, Math.min(60_000, Math.max(1000, error.retryAfterMs))))
          }
        }
        throw new Error('Local receiver start budget did not recover.')
      })
    } finally {
      for (const request of pending) { await request.cancel().catch(() => {}); request.close() }
    }
  },
  glassesPairing: async ({ browserName }, provide) => {
    if (browserName !== 'chromium' || process.env.OCULYR_AUTH_ARTIFACT_GUARD !== '1'
      || process.env.VITE_SUPABASE_URL !== liveOptions.projectUrl) throw new Error('Protected local glasses fixture required.')
    const pending: GlassesPairing[] = []
    try {
      await provide(async () => {
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const request = await new GlassesClient(liveOptions).start()
            pending.push(request); return request
          } catch (error) {
            // Only definite pre-creation quota rejection is retryable here.
            if (!(error instanceof ConnectError) || error.kind !== 'rate') throw error
            await new Promise(resolve => setTimeout(resolve, Math.min(60_000, Math.max(1000, error.retryAfterMs))))
          }
        }
        throw new Error('Local glasses creation budget did not recover.')
      })
    } finally {
      for (const request of pending) { await request.cancel().catch(() => {}); request.close() }
    }
  },
})
export { expect }
export async function expireLiveSession(request: PendingHandoff) {
  if (process.env.OCULYR_AUTH_ARTIFACT_GUARD !== '1' || !process.env.OCULYR_DB_LOCK_TOKEN
    || process.env.VITE_SUPABASE_URL !== liveOptions.projectUrl || !/^[a-f0-9-]{36}$/.test(request.ticket.id)) {
    throw new Error('Fixed local expiry fixture required.')
  }
  // Only a non-authorizing UUID enters the locked local test database command.
  await promisify(execFile)('docker', ['exec', 'supabase_db_oculyr-local', 'psql', '-X', '-U', 'postgres',
    '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
    `update private.session_handoffs set created_at=clock_timestamp()-interval '2 minutes', expires_at=clock_timestamp()-interval '1 minute' where id='${request.ticket.id}';`],
  { maxBuffer: 100_000 }).catch(() => { throw new Error('Local expiry setup failed; output withheld.') })
}
/** Explicitly save the open text (or the sole dirty library card), never a workspace. */
export async function saved(page: Page) {
  const app = page.locator('[data-workspace="cloud"]')
  await expect(app).toHaveAttribute('data-save-state', /^(dirty|saving|saved)$/)
  const editorSave = page.getByRole('button', { name: 'Save text', exact: true })
  if (await editorSave.count() && await editorSave.isEnabled()) {
    await editorSave.click()
  } else if (await app.getAttribute('data-save-state') === 'dirty') {
    const cardSave = page.getByRole('button', { name: /^Save text / })
    await expect(cardSave).toHaveCount(1)
    await cardSave.click()
  }
  await expect(app).toHaveAttribute('data-save-state', 'saved')
}
export const library = (page: Page) => page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).click()
export async function moveToFolder(page: Page, folder: string) {
  await page.getByRole('button', { name: 'Move to folder', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Move text', exact: true })
  await expect(dialog).toBeVisible()
  const root = dialog.getByRole('navigation', { name: 'Destination breadcrumb' }).getByRole('button', { name: 'Text library', exact: true })
  if (await root.count()) await root.click()
  if (folder !== 'No folder' && folder !== 'Text library') {
    for (const name of folder.split(' / ')) await dialog.getByRole('button', { name: `Open folder ${name}`, exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Move here', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}
export async function password(page: Page, confirmation = false, replacement?: string) {
  const value = replacement ?? process.env.OCULYR_TEST_PASSWORD
  if (!value) throw new Error('Local test credentials unavailable')
  await page.getByLabel('Password', { exact: true }).fill(value).catch(() => { throw new Error('Password field unavailable; value withheld') })
  if (confirmation) await page.getByLabel('Confirm password', { exact: true }).fill(value)
    .catch(() => { throw new Error('Confirmation field unavailable; value withheld') })
}
export async function emailLink(email: string, recovery = false): Promise<string> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch('http://127.0.0.1:55324/api/v1/messages?limit=100')
    if (!response.ok) throw new Error('Local test inbox unavailable')
    const data = await response.json() as { messages?: { ID: string; Subject: string; To?: { Address: string }[] }[] }
    const message = data.messages?.find(item => item.To?.some(to => to.Address.toLowerCase() === email.toLowerCase())
      && (recovery ? /reset|recover/i.test(item.Subject) : /confirm/i.test(item.Subject)))
    if (message) {
      const detail = await (await fetch(`http://127.0.0.1:55324/api/v1/message/${message.ID}`)).json() as { HTML?: string; Text?: string }
      const link = (detail.HTML ?? detail.Text ?? '').match(/https?:\/\/127\.0\.0\.1:55321\/auth\/v1\/verify\?[^"'<> \r\n]+/)?.[0]
      if (link) return link.replaceAll('&amp;','&')
      throw new Error('Local verification link unavailable; email contents withheld')
    }
    await new Promise(resolve => setTimeout(resolve,100))
  }
  throw new Error('Local verification email timed out')
}
export async function signupPending(page: Page, optIn = false) {
  const email = `writer-${randomUUID()}@example.invalid`
  await page.goto('/auth/sign-up')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await password(page,true)
  const choice = page.getByRole('checkbox', { name: /notifications, promotions and product updates/ })
  await expect(choice).not.toBeChecked()
  if (optIn) await choice.check()
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible()
  return email
}
export async function signup(page: Page) {
  const email = await signupPending(page)
  const link = await emailLink(email)
  await page.goto(link).catch(() => { throw new Error('Local confirmation navigation failed; link withheld') })
  await saved(page)
  return email
}
export async function signIn(page: Page, email: string, replacement?: string) {
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await password(page,false,replacement)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await saved(page)
}
export async function create(page: Page, title: string, text = 'First\n\nLast') {
  const previousPath = new URL(page.url()).pathname
  await page.getByRole('button', { name: 'New text', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).not.toBe(previousPath)
  await expect(page.getByLabel('Text title')).toHaveValue('Untitled text')
  await page.getByLabel('Text title').fill(title)
  await page.getByLabel('Text title').press('Tab')
  await page.getByLabel('Lyrics or script', { exact: true }).fill(text)
  await saved(page)
  return new URL(page.url()).pathname
}
export async function accountRequest(page: Page, path: string, method = 'GET', body?: unknown) {
  const token = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('oculyr.studio.auth.') && !key.endsWith('code-verifier'))
    if (!key) return null
    return (JSON.parse(localStorage.getItem(key)!) as { access_token?: string }).access_token ?? null
  })
  if (!token) throw new Error('Local account request unavailable; session contents withheld')
  const response = await fetch(`http://127.0.0.1:55321/rest/v1/${path}`, {
    method, headers: { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, data: await response.json() as unknown }
}
