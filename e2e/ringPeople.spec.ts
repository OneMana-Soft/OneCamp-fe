import { expect, test, type Locator, type Request } from "@playwright/test"
import { fakeCallServer, type FakePerson } from "./fakeCallServer"
import { SAM, reviewShotInThemes, stubBackend } from "./stubbedApp"

// A channel's call rings the members you choose (V-1436): Ring, beside
// Invite, lists the channel's members less you, those already in the call and
// its bots; the ones you check are rung in one POST /calls/{session}/ring, and
// the toast says how many the server rang. A popover at 1280; at 390 with
// touch the shared drawer, its "Ring N" pinned in the footer.
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  permissions: ["camera", "microphone"],
})
const CH = "c0ffee00-0000-4000-8000-0000000000e4"
const SID = "5e550000-0000-4000-8000-0000000000e4"
const YOU: FakePerson = { identity: SAM.user_uuid, name: SAM.user_full_name, attributes: { "oc.role": "participant", "oc.can": "" } }
const PRIYA: FakePerson = { identity: "9a1c0000-0000-4000-8000-0000000000a1", name: "Priya Shah" }
// user_name is the display name (lib/personName.ts displayNameOf reads it first).
const member = (user_uuid: string, user_full_name: string, is_bot = false) => ({ user_uuid, user_name: user_full_name, user_full_name, is_bot })
const ADA = member("ada00000-0000-4000-8000-0000000000a2", "Ada Okafor")
const JONAS = member("10a50000-0000-4000-8000-0000000000a3", "Jonas Berg")
const MAYA = member("3a7a0000-0000-4000-8000-0000000000a4", "Maya Iyer")
const MEMBERS = [member(SAM.user_uuid, SAM.user_full_name), member(PRIYA.identity, "Priya Shah"), ADA, JONAS, MAYA, member("b0700000-0000-4000-8000-0000000000a5", "Standup Bot", true)]
const TOKEN = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: SAM.user_uuid, name: SAM.user_full_name, video: {} })).toString("base64url")}.c2lnbmF0dXJl`

for (const [label, viewport, touch] of [
  ["at 1280", { width: 1280, height: 860 }, false],
  ["at 390 with touch", { width: 390, height: 844 }, true],
] as const) {
  test.describe(label, () => {
    test.use({ viewport, isMobile: touch, hasTouch: touch })
    const press = (target: Locator) => (touch ? target.tap({ timeout: 60_000 }) : target.click({ timeout: 60_000 }))

    test("Ring lists the channel's members not in the call and rings the ones chosen", async ({ page }, testInfo) => {
      test.setTimeout(120_000)
      const rings: unknown[] = []
      await stubBackend(page, testInfo, {
        "/config/client": { msg: "ok", data: { features: { calls: true } } },
        "/ch/getCallToken": { msg: "ok", data: { token: TOKEN } },
        "/ch/channelBasicInfo": { msg: "ok", channel_info: { ch_uuid: CH, ch_name: "launch", ch_is_admin: false, ch_call_active: true } },
        "/ch/channelInfoWithMemberAdminFlag": { msg: "ok", channel_info: { ch_uuid: CH, ch_name: "launch", ch_members: MEMBERS } },
        "/calls/current": { msg: "ok", data: { live: true, session: { id: SID, people: [{ identity: PRIYA.identity, user_uuid: PRIYA.identity, name: PRIYA.name, role: "participant", in_call: true }] }, you: { role: "participant", can: [] } } },
        [`/calls/${SID}/ring`]: (_url: URL, request: Request) => {
          rings.push(request.postDataJSON())
          return { msg: "ok", data: { rung: 2 } }
        },
      })
      const server = await fakeCallServer(page, { you: YOU, others: [PRIYA] })
      await page.goto(`/app/meet/ch/${CH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      await press(page.getByRole("button", { name: "Join now" }))
      await expect.poll(server.connected, { message: "the room connected to the fake call server", timeout: 30_000 }).toBe(true)

      await press(page.getByRole("button", { name: "Ring people from this channel" }))
      const list = page.getByRole("list", { name: "This channel's members" })
      await expect(list.getByRole("checkbox")).toHaveCount(3)
      for (const name of ["Ada Okafor", "Jonas Berg", "Maya Iyer"]) await expect(list.getByRole("checkbox", { name })).toBeVisible()
      await press(list.getByRole("checkbox", { name: "Ada Okafor" }))
      await press(list.getByRole("checkbox", { name: "Jonas Berg" }))
      const send = page.getByRole("button", { name: "Ring 2" })
      await expect(send).toBeInViewport()
      await reviewShotInThemes(page, "ring-people-open")

      await press(send)
      await expect(page.getByText("Ringing 2 people").first()).toBeVisible()
      expect(rings).toEqual([{ people: [ADA.user_uuid, JONAS.user_uuid] }])
      await expect(list).toBeHidden()
    })
  })
}
