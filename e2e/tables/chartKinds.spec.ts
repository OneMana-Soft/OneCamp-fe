import { expect, test, type Locator, type Page } from "@playwright/test"

import { routeChunks } from "../holdChunk"
import { SAM, reviewShot, SHOT_THEMES } from "../stubbedApp"
import { TableServer } from "./tableServer"

// gsheets-views-03 item 2: a table's chart view draws stacked bars, bars with a line, a scatter and a single number,
// each from the grid's own query with the view's filter (the server's answer here is TableServer's), at 1280 by mouse
// and at 390 by touch, where each choice opens as a sheet.

const fields = [
  { id: "item", name: "Item", type: "text" },
  { id: "stage", name: "Stage", type: "select", config: { options: [{ id: "o_q3000000000", label: "Q3" }, { id: "o_q4000000000", label: "Q4" }] } },
  { id: "owner", name: "Owner", type: "select", config: { options: [{ id: "o_ann00000000", label: "Ann" }, { id: "o_bo000000000", label: "Bo" }] } },
  { id: "amount", name: "Amount", type: "number" },
  { id: "cost", name: "Cost", type: "number" },
]

function sales() {
  const server = new TableServer(fields, [
    { item: "Booth", stage: "Q4", owner: "Ann", amount: 100, cost: 40 },
    { item: "Ads", stage: "Q4", owner: "Bo", amount: 200, cost: 90 },
    { item: "Print", stage: "Q4", owner: "Ann", amount: 50, cost: 10 },
    { item: "Venue", stage: "Q3", owner: "Bo", amount: 300, cost: 250 },
    { item: "Swag", stage: "Q3", owner: "Ann", amount: 20 },
  ])
  server.answersQuery = true
  return server
}

/** A saved view drawn as a single number: the sum of every amount it keeps. */
const TOTAL = "5a7e0000-0000-4000-8000-0000000000c5"

const tab = (page: Page, name: string) => page.getByRole("group", { name: "View", exact: true }).getByRole("button", { name, exact: true })
/** What each bar says to a screen reader (SvgChart): "Ann · Q4: 2", sorted. */
const bars = (page: Page) => page.locator("[data-table-chart] svg [data-bar]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")).sort())

for (const theme of SHOT_THEMES) {
  for (const device of [
    { name: "at 1280, by mouse", options: { colorScheme: theme }, touch: false, tag: "1280" },
    { name: "at 390, by touch", options: { colorScheme: theme, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, touch: true, tag: "390" },
  ]) {
    const press = (target: Locator) => (device.touch ? target.tap() : target.click())
    /** Picks an option of a chart's choice: a menu by mouse, a sheet by touch. */
    const pick = async (page: Page, choice: string, option: string) => {
      await press(page.getByRole("combobox", { name: choice, exact: true }))
      if (device.touch) await expect(page.getByRole("dialog", { name: choice })).toBeVisible()
      await press(page.getByRole("option", { name: option, exact: true }))
    }

    test(`${device.name} (${theme}), a table's chart draws stacked bars, bars with a line, a scatter and a single number`, async ({ browser }, testInfo) => {
      const server = sales()
      const sam = await server.open(browser, testInfo, SAM, device.options)
      const page = sam.page
      await press(tab(page, "Chart"))
      await expect.poll(() => bars(page), { timeout: 30_000 }).toEqual(["Count of rows · Q3: 2", "Count of rows · Q4: 3"])

      // Stacked: each stage's bar split by its owners.
      await pick(page, "Chart", "Stacked bar")
      await pick(page, "Split by", "Owner")
      await expect.poll(() => bars(page)).toEqual(["Ann · Q3: 1", "Ann · Q4: 2", "Bo · Q3: 1", "Bo · Q4: 1"])
      expect(server.queries.filter((q) => q.count && q.spec?.groups).at(-1)?.spec?.groups?.map((g) => g.field)).toEqual(["field:stage", "field:owner"])
      await expect(page.locator("[data-table-chart] figcaption")).toHaveText("Count of rows by Stage and Owner")
      await reviewShot(page, `table-chart-stacked-${device.tag}`, theme)

      // Bars and a line: each stage's sum of amounts, and its count of rows as a line on its own axis.
      await pick(page, "Chart", "Bar and line")
      await pick(page, "Measure", "Sum")
      await expect.poll(() => bars(page)).toEqual(["Sum of Amount · Q3: 320", "Sum of Amount · Q4: 350"])
      await expect(page.locator('[data-table-chart] [data-series-line="Count of rows"]')).toBeVisible()
      await expect(page.locator('[data-table-chart] text[data-axis="right"]').first()).toBeVisible()
      await reviewShot(page, `table-chart-combo-${device.tag}`, theme)

      // A scatter: each row with both numbers, cost up and amount across (Swag has no cost: no dot).
      await pick(page, "Chart", "Scatter")
      await expect(page.locator("[data-table-chart] [data-scatter-point]")).toHaveCount(4, { timeout: 30_000 })
      const dots = server.queries.filter((q) => q.spec?.filter).at(-1)
      expect(JSON.stringify(dots?.spec?.filter)).toContain('"operator":"not_empty"')
      await reviewShot(page, `table-chart-scatter-${device.tag}`, theme)

      // A single number: the sum of every amount the view keeps.
      await pick(page, "Chart", "Single number")
      await expect(page.locator("[data-table-chart] [data-chart-number]")).toHaveText("670")
      await expect(page.locator("[data-table-chart] figcaption")).toHaveText("Sum of Amount")
      await reviewShot(page, `table-chart-number-${device.tag}`, theme)

      // Nothing runs off a phone's screen.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
      await sam.close()
    })

    // Every kind is SvgChart's own, and a single number comes with the chart view's code (ChartPart: the view's chunk
    // and SvgChart's, asked for together by withSvgChart). When that code can't come (a dropped connection), the view
    // keeps its chart skeleton under the view's tabs, as every view of the page does (lazyView), and nothing is drawn
    // wrong; once the connection is back, the Chart tab under the pointer or a finger asks again (warmView) and the
    // number draws.
    test(`${device.name} (${theme}), a single number whose code can't come keeps the chart's skeleton, and the Chart tab draws it`, async ({ browser }, testInfo) => {
      const server = sales()
      server.savedViews = [{ id: TOTAL, table_id: server.id, name: "Total", type: "chart", config: JSON.stringify({ display: { chart: { type: "number", op: "sum", valueField: "amount" } } }), position: 0 }]
      // While held, every chunk that carries the chart view or its number fails, told by its own text on every request
      // however the bundler groups them, and so does every later ask at a URL that failed: the runtime's second try,
      // the recovery's probe (a HEAD, with no text). Refusing the number's chunk alone let the view come without it
      // (V-1510): withSvgChart draws a view whose chart code failed, so the skeleton lasted only the runtime's retry.
      const chartCode = ["data-table-chart", "data-chart-number"]
      const held = new Set<string>()
      const refused = new Set<string>()
      let holding = true
      const sam = await server.open(browser, testInfo, SAM, device.options, TOTAL, (context) =>
        routeChunks(context, (body, request) => {
          const marks = chartCode.filter((mark) => body.includes(mark))
          if (!holding || (!marks.length && !refused.has(request.url()))) return "through"
          marks.forEach((mark) => held.add(mark))
          refused.add(request.url())
          return "refuse"
        }),
      )
      const page = sam.page
      await expect.poll(() => held.size, { timeout: 30_000 }).toBe(chartCode.length)
      await expect(tab(page, "Chart")).toHaveAttribute("aria-pressed", "true")
      await expect(page.locator("[data-table-chart]")).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
      await reviewShot(page, `table-chart-number-held-${device.tag}`, theme)
      holding = false
      await press(tab(page, "Chart"))
      await expect(page.locator("[data-table-chart] [data-chart-number]")).toHaveText("670", { timeout: 30_000 })
      await expect(page.locator("[data-table-chart] figcaption")).toHaveText("Sum of Amount")
      await sam.close()
    })

    // A scatter is drawn by the app's one scatter (ScatterChart), a chunk of its own that comes through lazyPiece. When
    // that code can't come, the chart says so in its own room with Try again, and nothing reaches the page's error
    // boundary; once the connection is back, Try again under the pointer or a finger draws the dots.
    test(`${device.name} (${theme}), a scatter whose code can't come says so in the chart's room, and Try again draws it`, async ({ browser }, testInfo) => {
      const server = sales()
      server.savedViews = [{ id: TOTAL, table_id: server.id, name: "Spread", type: "chart", config: JSON.stringify({ display: { chart: { type: "scatter", xField: "amount", yField: "cost" } } }), position: 0 }]
      // The chunk that carries the scatter fails on every request, its recovery probe too, while held.
      let lost: string | undefined
      let holding = true
      const sam = await server.open(browser, testInfo, SAM, device.options, TOTAL, (context) =>
        context.route("**/_next/static/chunks/*.js", async (route) => {
          // Then the connection is back: no response is read here that could outlive the page.
          if (!holding) return route.fallback()
          if (route.request().url() === lost) return route.abort("internetdisconnected")
          const response = await route.fetch()
          const body = await response.text()
          if (holding && body.includes("data-scatter-chart")) {
            lost = route.request().url()
            return route.abort("internetdisconnected")
          }
          return route.fulfill({ response, body })
        }),
      )
      const page = sam.page
      await expect.poll(() => lost, { timeout: 30_000 }).toBeTruthy()
      const failed = page.locator("[data-chart-failed]")
      await expect(failed).toContainText("Couldn't load this chart", { timeout: 30_000 })
      await expect(tab(page, "Chart")).toHaveAttribute("aria-pressed", "true")
      await expect(page.getByText("Something broke on this page")).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
      // The row wraps its words in the chart's room, Try again in view (a row as wide as its words runs past a pane's edge).
      const room = await failed.boundingBox()
      const again = await failed.getByRole("button", { name: /Try again/ }).boundingBox()
      const right = again ? again.x + again.width : Infinity
      expect(room && again ? [right <= room.x + room.width + 1, right <= (page.viewportSize()?.width ?? 0)] : "no box").toEqual([true, true])
      await reviewShot(page, `table-chart-scatter-failed-${device.tag}`, theme)
      holding = false
      await press(failed.getByRole("button", { name: /Try again/ }))
      await expect(page.locator("[data-table-chart] [data-scatter-point]")).toHaveCount(4, { timeout: 30_000 })
      await expect(failed).toHaveCount(0)
      await sam.close()
    })

    // A phone's chart says what it can't draw: a read that failed (with Try again), part of a view (a scatter
    // draws one window of rows, SCATTER_DOTS), and a table with nothing in it.
    if (device.touch)
      test(`${device.name} (${theme}), a chart says when a read fails, when it draws part of a view, and when there's nothing to draw`, async ({ browser }, testInfo) => {
        const server = new TableServer(fields, Array.from({ length: 520 }, (_, i) => ({ item: `Row ${i + 1}`, stage: i % 2 ? "Q3" : "Q4", owner: "Ann", amount: i, cost: i % 37 })))
        server.answersQuery = true
        server.groupCountsFailing = 1
        const sam = await server.open(browser, testInfo, SAM, device.options)
        const page = sam.page
        await press(tab(page, "Chart"))
        await expect(page.getByText("Couldn't load this chart").first()).toBeVisible({ timeout: 30_000 })
        await reviewShot(page, `table-chart-error-${device.tag}`, theme)
        await press(page.getByRole("button", { name: /Try again/ }))
        await expect.poll(() => bars(page), { timeout: 30_000 }).toEqual(["Count of rows · Q3: 260", "Count of rows · Q4: 260"])

        await pick(page, "Chart", "Scatter")
        await expect(page.locator("[data-table-chart] [data-scatter-point]")).toHaveCount(500, { timeout: 30_000 })
        await expect(page.getByRole("status").filter({ hasText: "The first 500 of 520 rows" })).toBeVisible()
        await reviewShot(page, `table-chart-scatter-many-${device.tag}`, theme)
        await sam.close()

        const empty = new TableServer(fields, [])
        empty.answersQuery = true
        const none = await empty.open(browser, testInfo, SAM, device.options)
        await press(tab(none.page, "Chart"))
        await expect(none.page.getByText("Nothing to chart yet")).toBeVisible({ timeout: 30_000 })
        await reviewShot(none.page, `table-chart-empty-${device.tag}`, theme)
        await none.close()
      })
  }
}
