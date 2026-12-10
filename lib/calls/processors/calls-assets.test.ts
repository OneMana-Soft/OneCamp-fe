import { describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import vendored from "./vendored.json"
import { RNNOISE, STUDIO, SEGMENTER_MODEL, SEGMENTER_MODEL_SHA256, VISION_FILESET } from "./assets"

// The files the call effects load are served by this server, never fetched
// from anyone else's (MediaPipe's defaults are a CDN and Google's storage),
// and each one's licence is written down beside it.

const root = join(__dirname, "..", "..", "..")
const read = (p: string) => readFileSync(join(root, p), "utf8")
const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string>; scripts: Record<string, string> }

describe("the call effects' files", () => {
  it("are the installed packages' own, at the versions package.json pins", () => {
    for (const p of vendored.packages) {
      if ("source" in p) continue // built here (tools/opus-bwe), not installed
      expect(pkg.dependencies[p.pkg], p.pkg).toBe(p.version)
      const installed = JSON.parse(read(`node_modules/${p.pkg}/package.json`)) as { version: string }
      expect(installed.version, p.pkg).toBe(p.version)
      expect(p.dir, p.pkg).toBe(`calls/vendor/${p.pkg.split("/").pop()}@${p.version}`)
      // An upgrade that moved a file, or a package changed under the same
      // version, fails here, not in someone's call.
      for (const [from, , sha256] of p.files) {
        const file = join(root, "node_modules", p.pkg, from)
        expect(existsSync(file), `${p.pkg}/${from}`).toBe(true)
        expect(createHash("sha256").update(readFileSync(file)).digest("hex"), `${p.pkg}/${from}`).toBe(sha256)
      }
    }
  })

  it("are where the processors look for them", () => {
    const out = (pkgName: string) => vendored.packages.find((p) => p.pkg === pkgName)!
    const vision = out("@mediapipe/tasks-vision")
    expect(VISION_FILESET).toBe(`/${vision.dir}`)
    // MediaPipe's FilesetResolver asks for these four by name, SIMD or not.
    expect(vision.files.map(([, to]) => to).sort()).toEqual(["vision_wasm_internal.js", "vision_wasm_internal.wasm", "vision_wasm_nosimd_internal.js", "vision_wasm_nosimd_internal.wasm"])
    const noise = out("@sapphi-red/web-noise-suppressor")
    for (const url of Object.values(RNNOISE)) expect(noise.files.map(([, to]) => `/${noise.dir}/${to}`)).toContain(url)
  })

  it("are copied before every build and dev server, and kept out of git", () => {
    expect(pkg.scripts.build).toMatch(/^node scripts\/vendor-assets\.mjs && next build/)
    expect(pkg.scripts.dev).toMatch(/^node scripts\/vendor-assets\.mjs && next dev/)
    expect(read(".gitignore")).toContain("/public/calls/vendor/")
  })

  it("are kept by the browser for good, since each path names its version or hash", () => {
    const config = read("next.config.ts")
    expect(config).toContain('source: "/calls/:dir(vendor|models)/:path*"')
    expect(config).toContain("public, max-age=31536000, immutable")
  })

  it("include the segmenter's model, unchanged since it was downloaded", () => {
    const model = readFileSync(join(root, "public", SEGMENTER_MODEL))
    expect(createHash("sha256").update(model).digest("hex")).toBe(SEGMENTER_MODEL_SHA256)
    expect(SEGMENTER_MODEL).toContain(SEGMENTER_MODEL_SHA256.slice(0, 8))
  })

  it("each have their licence written down beside them", () => {
    const notices = read("public/calls/THIRD-PARTY-NOTICES.txt")
    for (const p of vendored.packages) {
      expect(notices, p.pkg).toContain(`${p.pkg.split("/").pop()} ${p.version}`.replace("tasks-vision", "MediaPipe Tasks Vision"))
      expect(notices).toContain(p.dir.replace(/^calls\//, "calls/"))
    }
    expect(notices).toContain("Apache License, Version 2.0")
    expect(notices).toContain(SEGMENTER_MODEL_SHA256)
    // RNNoise's own terms, which a binary of it must carry.
    expect(notices).toContain("Redistribution and use in source and binary forms")
    expect(read("public/calls/LICENSE-APACHE-2.0.txt")).toContain("Apache License")
  })

  it("are never asked of anyone else's server", () => {
    for (const file of ["lib/calls/processors/background.ts", "lib/calls/processors/noise.ts"]) {
      const src = read(file)
      expect(src, file).not.toMatch(/https?:\/\//)
    }
    expect(read("lib/calls/processors/background.ts")).toContain("assetPaths: { tasksVisionFileSet: VISION_FILESET, modelAssetPath: SEGMENTER_MODEL }")
  })
})

describe("Opus's bandwidth extension (studio sound)", () => {
  const bwe = vendored.packages.find((p) => p.pkg === "opus-bwe") as { version: string; licence: string; source: string; dir: string; files: string[][] } | undefined

  it("is built here from Xiph's release, kept in git, and carries its BSD licence", () => {
    expect(bwe, "opus-bwe in vendored.json").toBeDefined()
    expect(bwe!.version).toBe("1.6.1")
    expect(bwe!.licence).toBe("BSD-3-Clause")
    expect(bwe!.source).toBe("vendor/opus-bwe@1.6.1")
    expect(bwe!.dir).toBe("calls/vendor/opus-bwe@1.6.1")
    // Xiph's COPYING, unchanged (opus-1.6.1/COPYING).
    expect(bwe!.files).toContainEqual(["COPYING", "COPYING", "01e1167d54a096d123cf6dfbbeb19587278845c6481d2d66d545669846079551"])
    for (const [from, to, sha256] of bwe!.files) {
      const file = join(root, bwe!.source, from)
      expect(existsSync(file), from).toBe(true)
      expect(createHash("sha256").update(readFileSync(file)).digest("hex"), from).toBe(sha256)
      // Served for good (immutable): a changed build is a new name.
      if (to !== "COPYING") expect(to, from).toContain(sha256.slice(0, 8))
    }
    for (const url of Object.values(STUDIO)) expect(bwe!.files.map(([, to]) => `/${bwe!.dir}/${to}`)).toContain(url)
  })

  it("is built by a script that pins Xiph's tarball and the compiler image", () => {
    const build = read("tools/opus-bwe/build.sh")
    expect(build).toContain("6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1")
    expect(build).toMatch(/emscripten\/emsdk:[0-9.]+@sha256:[0-9a-f]{64}/)
    expect(build).toContain("--network=none")
    expect(read("scripts/vendor-assets.mjs")).toContain("p.source")
  })
})
