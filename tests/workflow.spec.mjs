import { test, expect } from '@playwright/test'

test('recover from a missing route and find the experiment directory', async ({ context, page }) => {
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.href === 'https://lab.dmxsan.dev/') return route.fulfill({ contentType: 'text/html', body: '<title>XLab</title>' })
    if (url.origin !== 'https://portal.test') return route.abort()
    const files = new Map([['/', 'index.html'], ['/404.html', '404.html'], ['/assets/portal.css', 'assets/portal.css']])
    const path = files.get(url.pathname)
    return path ? route.fulfill({ path }) : route.abort()
  })
  await page.goto('https://portal.test/404.html')
  await page.getByRole('link', { name: 'Portal home' }).click()
  const destination = page.getByRole('link', { name: /XLab Interactive Experiments/ })
  await expect(destination).toHaveAttribute('href', 'https://lab.dmxsan.dev')
  const opened = page.waitForEvent('popup')
  await destination.click()
  const lab = await opened
  await expect(lab).toHaveURL('https://lab.dmxsan.dev/')
  expect(await lab.evaluate(() => window.opener === null)).toBe(true)
})
