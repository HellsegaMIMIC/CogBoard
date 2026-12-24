import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const root = resolve(import.meta.dirname, '..')
const appDir = join(root, 'app')
const { chromium } = createRequire(join(appDir, 'package.json'))('playwright')
const browserExe = process.env.CHROMIUM_PATH || [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].find(p => existsSync(p))

const tmpBackup = join(tmpdir(), 'cogboard-home-test-' + Date.now())
mkdirSync(tmpBackup, { recursive: true })
const shotDir = process.env.HOME_SHOT_DIR || ''
if (shotDir) mkdirSync(shotDir, { recursive: true })

const port = 4393
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: appDir,
  env: { ...process.env, PORT: String(port), MB_MANAGED: '0', MB_DISABLE_AI: '1', MB_DISABLE_PYTHON: '1', MB_BACKUP_DIR: tmpBackup },
  stdio: ['ignore', 'pipe', 'pipe']
})

async function waitUp(url) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(url)
      if (r.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 150))
  }
  throw new Error('Server did not start on ' + url)
}

let browser
try {
  const origin = `http://127.0.0.1:${port}`
  await waitUp(origin + '/')
  browser = await chromium.launch({ executablePath: browserExe, headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 840 } })
  const page = await ctx.newPage()

  const errors = [], requests = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('request', r => requests.push(new URL(r.url()).pathname))

  // 1. Landing on ?view=home opens Figma-style Home automatically with zero specialist loads & no '主页' badge
  await page.goto(origin + '/?view=home')
  await page.locator('#homeOverlay:not([hidden])').waitFor()
  assert.equal(await page.locator('.home-brand .home-badge').count(), 0, 'Logo should not have 主页 badge')
  const forbidden = /circuit-3d|three\.min|math-compute|atg-compute|external-tools|circuit-bench-tool/
  assert.equal(requests.some(p => forbidden.test(p)), false, 'Home cold start loaded specialist module')
  console.log('PASS 1: ?view=home opens Figma Home overlay (no badge, zero specialist loads)')

  // 2. Create a board from Home ("+ 新建空白白板"), add shapes/sticky, rename title, and return to Home via Logo (#docs)
  await page.locator('#new').click()
  await page.locator('#homeOverlay').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#homeBtn').count(), 0, 'Canvas header should not have separate #homeBtn')
  await page.locator('#title').fill('物理笔记 · 第一章')
  await page.locator('#title').press('Enter')
  // Add a sticky note and a rect so thumbnail has real visual SVG elements
  const boardBox = await page.locator('#board').boundingBox()
  await page.keyboard.press('y')
  await page.mouse.click(boardBox.x + 280, boardBox.y + 220)
  await page.locator('#editor[open]').waitFor()
  await page.locator('#editor textarea, #editor input[type="text"]').first().fill('牛顿第二定律 F = ma')
  await page.locator('#accept').click()
  await page.keyboard.press('r')
  await page.mouse.click(boardBox.x + 560, boardBox.y + 260)
  await page.locator('#editor[open]').waitFor()
  await page.locator('#accept').click()
  await page.waitForTimeout(400)
  if (shotDir) await page.screenshot({ path: join(shotDir, '03-canvas-header.png') })
  await page.locator('#docs').click()
  await page.locator('#homeOverlay:not([hidden])').waitFor()
  await page.waitForTimeout(350)

  // Verify live SVG thumbnail rendered inside card
  const svgCount = await page.locator('#homeBoardContainer .home-card svg').count()
  assert.ok(svgCount >= 1, 'Expected live SVG board thumbnail inside card')
  console.log('PASS 2: board created, edited, returned to Home via Logo (#docs) with live SVG thumbnail')

  // 3. Create a second board via Duplicate menu, then Rename it inline
  const firstMore = page.locator('.home-card', { hasText: '物理笔记 · 第一章' }).locator('.home-more-btn')
  await firstMore.click()
  await page.locator('#homeMenu:not([hidden])').waitFor()
  await page.locator('#homeMenu [data-menu-act="duplicate"]').click()
  await page.locator('.home-card', { hasText: '物理笔记 · 第一章 副本' }).waitFor()

  // Inline rename the duplicate
  await page.locator('.home-card', { hasText: '物理笔记 · 第一章 副本' }).locator('.home-more-btn').click()
  await page.locator('#homeMenu [data-menu-act="rename"]').click()
  const renameInput = page.locator('.home-rename-input')
  await renameInput.waitFor()
  await renameInput.fill('电路草稿 · RC 仿真')
  await renameInput.press('Enter')
  await page.locator('.home-card', { hasText: '电路草稿 · RC 仿真' }).waitFor()
  console.log('PASS 3: duplicate and inline rename work cleanly')

  // 4. Star a board, switch to Starred filter, test Search, and switch to List view
  await page.locator('.home-card', { hasText: '物理笔记 · 第一章' }).locator('.home-star-btn').click()
  await page.locator('[data-home-filter="starred"]').click()
  assert.equal(await page.locator('.home-card').count(), 1)
  assert.ok(await page.locator('.home-card', { hasText: '物理笔记 · 第一章' }).isVisible())

  await page.locator('[data-home-filter="recent"]').click()
  if (shotDir) await page.screenshot({ path: join(shotDir, '01-home-grid.png') })

  await page.locator('[data-home-view="list"]').click()
  await page.locator('.home-list-row').first().waitFor()
  if (shotDir) await page.screenshot({ path: join(shotDir, '02-home-list.png') })

  await page.locator('#homeSearch').fill('电路')
  assert.equal(await page.locator('.home-list-row').count(), 1)
  await page.locator('#homeSearchClear').click()
  await page.locator('[data-home-view="grid"]').click()
  console.log('PASS 4: star filter, search, and grid/list view toggle work')

  // 5. Delete the renamed board with confirmation modal
  await page.locator('.home-card', { hasText: '电路草稿 · RC 仿真' }).locator('.home-more-btn').click()
  await page.locator('#homeMenu [data-menu-act="delete"]').click()
  await page.locator('#homeConfirm:not([hidden])').waitFor()
  await page.locator('#homeConfirmOk').click()
  await page.locator('#homeConfirm').waitFor({ state: 'hidden' })
  await page.waitForTimeout(200)
  assert.equal(await page.locator('.home-card', { hasText: '电路草稿 · RC 仿真' }).count(), 0)
  console.log('PASS 5: delete with confirmation removes board cleanly')

  // 6. Built-in courses stay directly inside Home (#examplesCatalog) with all 52 courses & real SVG thumbnails!
  await page.locator('#examples').click()
  await page.locator('#examplesCatalog').waitFor()
  const courseCards = await page.locator('#examplesCatalog .home-course-card').count()
  assert.equal(courseCards, 52, 'Expected all 52 built-in courses inside Home')
  const courseSvgs = await page.locator('#examplesCatalog .home-course-card .home-thumb svg').count()
  assert.equal(courseSvgs, 52, 'Expected all 52 built-in courses to render SVG thumbnails')

  // Verify dedicated 大模型与 GPT category pill filters to 18 Karpathy/modern courses across 3 subgroups
  await page.locator('[data-course-cat="llm"]').click()
  assert.equal(await page.locator('#examplesCatalog .home-course-group').count(), 3, 'Expected 3 Karpathy subgroups (GPT + nanochat + modern)')
  assert.equal(await page.locator('#examplesCatalog .home-course-card').count(), 18, 'Expected 18 courses in llm category')
  if (shotDir) await page.screenshot({ path: join(shotDir, '02-home-courses-llm.png') })

  // Open AK-00 and verify its 3 clickable external link cards render cleanly
  await page.locator('#examplesCatalog .home-course-card', { hasText: '卡帕西 00' }).click()
  await page.locator('#homeOverlay').waitFor({ state: 'hidden' })
  await page.waitForFunction(() => window.mathboard?.read().docId === 'course-AK-00-tensor1')
  assert.equal(await page.locator('.node[data-type="link"] a.cb-link-title').count(), 3, 'Expected 3 clickable link cards on AK-00')
  if (shotDir) await page.screenshot({ path: join(shotDir, '04-ak00-board.png') })
  await page.locator('#docs').click()
  await page.locator('#homeOverlay:not([hidden])').waitFor()
  await page.locator('#examples').click()
  await page.locator('[data-course-cat="llm"]').click()
  for (const num of ['15', '16', '17']) {
    await page.locator('#examplesCatalog .home-course-card', { hasText: '卡帕西 ' + num }).click()
    await page.locator('#homeOverlay').waitFor({ state: 'hidden' })
    await page.waitForFunction(k => window.mathboard?.read().docId === 'course-AK-' + k + '-tensor1', num)
    assert.ok(await page.locator('.node[data-id="detail2"] .cb-callout-pop a.cb-ext-link').count() >= 3, 'Expected clickable links on AK-' + num)
    await page.locator('#docs').click()
    await page.locator('#homeOverlay:not([hidden])').waitFor()
    await page.locator('#examples').click()
    await page.locator('[data-course-cat="llm"]').click()
  }
  await page.locator('[data-course-cat="all"]').click()
  if (shotDir) await page.screenshot({ path: join(shotDir, '02-home-courses-thumbs.png') })

  // Open a PLCdev circuit course (f02) and verify deterministic course-* docId + unified 课程 badge in Recent!
  await page.locator('#examplesCatalog [data-lt-course="f02"]').click()
  await page.locator('#homeOverlay').waitFor({ state: 'hidden' })
  await page.waitForFunction(() => window.mathboard?.read().docId === 'course-lt-course-f02')
  await page.waitForTimeout(350)
  await page.locator('#docs').click()
  await page.locator('#homeOverlay:not([hidden])').waitFor()
  await page.waitForTimeout(350)
  const f02Card = page.locator('.home-card[data-doc-card="course-lt-course-f02"]')
  await f02Card.waitFor()
  assert.equal(await f02Card.locator('.home-tag-course').count(), 1, 'Opened circuit course must show unified 课程 badge')
  if (shotDir) await page.screenshot({ path: join(shotDir, '01-home-recent-with-course.png') })

  // 7. Clicking a card opens that board and closes Home; Alt+H reopens Home; Esc closes Home
  await page.locator('.home-card', { hasText: '物理笔记 · 第一章' }).click()
  await page.locator('#homeOverlay').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#title').inputValue(), '物理笔记 · 第一章')

  await page.keyboard.press('Alt+h')
  await page.locator('#homeOverlay:not([hidden])').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#homeOverlay').waitFor({ state: 'hidden' })
  console.log('PASS 6: all 52 courses render SVG thumbnails, llm category (18 / 3 groups) & AK-00 links & AK-15–17, unified course badge; card click / Alt+H / Esc work')

  assert.deepEqual(errors, [], 'Unexpected console/page errors: ' + errors.join('; '))
  console.log('ALL HOME BROWSER CHECKS PASSED')
} finally {
  if (browser) await browser.close()
  server.kill()
  rmSync(tmpBackup, { recursive: true, force: true })
}
