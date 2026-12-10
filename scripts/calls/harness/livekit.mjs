// The call server the join harness measures against (zoom-10): LiveKit's own
// release binary at the version every compose ships (livekit/livekit-server
// v1.11.0), its tarball's sha256 pinned from the release's checksums.txt and
// cached under node_modules/.cache (gitignored). The binary rather than the
// image: the CI job's runner (and act's container, ci-local) has no Docker
// daemon of its own to start the image in, and a local run goes inside a
// network namespace (browser-isolated) where the binary needs nothing but
// loopback. The tarball is checked on every start and the binary extracted
// from it again, so what runs is always the pinned release.
//
//   node scripts/calls/harness/livekit.mjs   fetches and checks it (once, online)
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import os from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

/** Tokens for this server come from the one signer, which the e2e spec shares. */
export { devToken } from "./devToken.mjs"

export const LIVEKIT_VERSION = "1.11.0"
/** The release's tarballs by Node's process.arch: [its name, its sha256 in the release's checksums.txt]. */
const TARBALLS = {
  x64: ["amd64", "3e76ed51ecdfefc3005e4257095dccd1ccc8f8b77517d9f2353de7906650b68b"],
  arm64: ["arm64", "6741466bc12e75544338292ab2c1c02c02f3c626568230b5548fffc53e5a87ff"],
}
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..")
export const CACHE = process.env.LIVEKIT_CACHE || join(ROOT, "node_modules/.cache/livekit-server", `v${LIVEKIT_VERSION}`)

const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * The pinned livekit-server binary's path: the cached tarball checked against
 * its pinned sha256 (fetched from the release when missing or wrong), and the
 * binary extracted from it.
 * @param {{ log?: (line: string) => void }} [options]
 * @returns {Promise<string>}
 */
export async function livekitBinary({ log = console.log } = {}) {
  const pinned = process.platform === "linux" ? TARBALLS[process.arch] : undefined
  if (!pinned) throw new Error(`livekit: no pinned v${LIVEKIT_VERSION} release for ${process.platform}/${process.arch}`)
  const [arch, sum] = pinned
  const name = `livekit_${LIVEKIT_VERSION}_linux_${arch}.tar.gz`
  const tgz = join(CACHE, name)
  mkdirSync(CACHE, { recursive: true })
  if (!existsSync(tgz) || sha256(tgz) !== sum) {
    const url = `https://github.com/livekit/livekit/releases/download/v${LIVEKIT_VERSION}/${name}`
    log(`livekit: fetching ${url}`)
    let res
    try {
      res = await fetch(url)
    } catch (e) {
      throw new Error(`livekit: can't fetch ${url} (${e?.cause?.code ?? e}); offline runs need the tarball in ${CACHE} first`)
    }
    if (!res.ok) throw new Error(`livekit: ${url} answered ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    const got = createHash("sha256").update(buf).digest("hex")
    if (got !== sum) throw new Error(`livekit: ${url} has sha256 ${got}, pinned ${sum}`)
    writeFileSync(`${tgz}.part`, buf)
    renameSync(`${tgz}.part`, tgz)
  }
  execFileSync("tar", ["-xzf", tgz, "-C", CACHE, "livekit-server"])
  return join(CACHE, "livekit-server")
}

/** Whether something answers HTTP at `url` within `ms`. */
async function answers(url, ms = 500) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(ms) })
    return true
  } catch {
    return false
  }
}

/** The host's first non-loopback IPv4 address: Chromium never offers a loopback candidate, so the media goes there. */
export function lanIp() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address
  return null
}

/**
 * Starts the pinned server in --dev mode, its signal on 127.0.0.1:7880 and
 * its media on the host's own address (lanIp: ICE on a 127.0.0.1 node IP
 * fails, "could not establish pc connection"), and waits until
 * it answers. Fails with a reason when the port is already taken (another
 * server's numbers would be measured), when the binary exits, or when it
 * doesn't answer within `waitMs`.
 * @param {{ logFile: string, nodeIp?: string, waitMs?: number, log?: (line: string) => void }} options
 * @returns {Promise<{ url: string, http: string, version: string, stop: () => Promise<void> }>}
 */
export async function startLivekit({ logFile, nodeIp = process.env.LK_NODE_IP || lanIp() || "127.0.0.1", waitMs = 15000, log = console.log }) {
  const http = "http://127.0.0.1:7880"
  if (await answers(http)) throw new Error(`livekit: something already answers on ${http}; stop it first (its numbers aren't the pinned server's)`)
  const bin = await livekitBinary({ log })
  const version = execFileSync(bin, ["--version"]).toString().trim()
  if (!version.includes(LIVEKIT_VERSION)) throw new Error(`livekit: ${bin} says "${version}", pinned ${LIVEKIT_VERSION}`)
  const out = openSync(logFile, "w")
  const child = spawn(bin, ["--dev", "--bind", "127.0.0.1", ...(nodeIp === "127.0.0.1" ? [] : ["--bind", nodeIp]), "--node-ip", nodeIp], { stdio: ["ignore", out, out] })
  let exited = null
  child.on("exit", (code, signal) => (exited = `exited (${signal ?? code})`))
  child.on("error", (e) => (exited = `didn't start (${e.message})`))
  const tail = () => readFileSync(logFile, "utf8").trim().split("\n").slice(-5).join(" | ")
  const until = Date.now() + waitMs
  while (!(await answers(http, 300))) {
    if (exited) throw new Error(`livekit: the server ${exited}: ${tail()}`)
    if (Date.now() > until) {
      child.kill("SIGKILL")
      throw new Error(`livekit: no answer on ${http} in ${waitMs} ms: ${tail()}`)
    }
    await sleep(100)
  }
  log(`livekit: ${version} on ${http}, node ip ${nodeIp}, pid ${child.pid}`)
  const stop = async () => {
    if (exited) return
    child.kill("SIGTERM")
    for (let i = 0; i < 50 && !exited; i++) await sleep(100)
    if (!exited) child.kill("SIGKILL")
  }
  return { url: http.replace(/^http/, "ws"), http, version, stop }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  livekitBinary().then(
    (bin) => console.log(`livekit: ${bin} (${execFileSync(bin, ["--version"]).toString().trim()})`),
    (e) => {
      console.error(String(e.message ?? e))
      process.exit(1)
    },
  )
}
