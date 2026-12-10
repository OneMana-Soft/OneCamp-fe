import { ImageResponse } from "next/og";
import { EYEBROW, hostingOf } from "./og/linkPreview";

/**
 * The card people see when a OneCamp link is shared.
 *
 * There was none. Every share of the workspace, and of the public demo, rendered
 * as a bare link with no image, no title and no description, on the channel that
 * sends this product more visitors than any other.
 *
 * Deliberately edition-neutral: it names the modules both editions ship and says
 * nothing about AI, so the same card is correct on the AI build, the AI-free
 * build and the demo, and cannot become a claim one of them fails to keep.
 *
 * Design v3 (8 Dec 2026, UX-REVIEW 7 Dec A32): the graphite frame with the
 * campfire glow in the house orange, the logo's gradient ring, the six modules
 * as tiles in their camp hues, set in Inter (static cuts of the app's own font,
 * app/og, server-only). It was the retired cream and terracotta look in the
 * renderer's fallback face. Where the workspace runs is said as the server says
 * it, and not at all without an answer (app/og/linkPreview).
 */
export const runtime = "edge";
export const alt = "OneCamp: chat, docs, tasks, whiteboards, calendar and calls in one workspace";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The dark theme's frame and ink (app/globals.css .dark), and the logo's two stops. */
const FRAME = "#0B0C0E";
const RAISED = "#16181D";
const INK = "#F4F5F7";
const INK_2 = "#A9ADB6";
const LOGO_FROM = "#FF8A00";
const LOGO_TO = "#FF3D00";
/** --glow, the theme's campfire. */
const GLOW = "255, 110, 30";

/** The six modules in their camp hues (app/globals.css --camp-*): chat sky, docs lake, tasks moss, whiteboards berry, calendar sun, calls dusk. */
const MODULES: Array<[string, string]> = [
  ["Chat", "#3B7DDD"],
  ["Docs", "#0E97A6"],
  ["Tasks", "#2F9E5B"],
  ["Whiteboards", "#D9467C"],
  ["Calendar", "#B98200"],
  ["Calls", "#7B61D9"],
];

const font = (file: string) => fetch(new URL(`./og/${file}`, import.meta.url)).then((res) => res.arrayBuffer());

export default async function OpenGraphImage() {
  const [display, text, hosting] = await Promise.all([font("inter-display-600.woff"), font("inter-text-400.woff"), hostingOf()]);
  const eyebrow = hosting ? EYEBROW[hosting] : null;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 88px",
          background: FRAME,
          backgroundImage: `radial-gradient(circle at 12% 108%, rgba(${GLOW}, 0.34), rgba(${GLOW}, 0) 52%), radial-gradient(circle at 96% -8%, rgba(${GLOW}, 0.16), rgba(${GLOW}, 0) 40%)`,
          fontFamily: "Inter",
          color: INK,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="48" height="48" viewBox="0 0 24 24">
            <defs>
              <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor={LOGO_FROM} />
                <stop offset="1" stopColor={LOGO_TO} />
              </linearGradient>
            </defs>
            <circle cx="12" cy="12" r="8" fill="none" strokeWidth="4" stroke="url(#ring)" />
          </svg>
          <div style={{ display: "flex", fontSize: 38, fontWeight: 600, letterSpacing: -0.5 }}>OneCamp</div>
          {eyebrow ? (
            <div
              style={{
                display: "flex",
                marginLeft: 14,
                padding: "8px 18px",
                borderRadius: 999,
                fontSize: 22,
                fontWeight: 400,
                color: "#FFB27A",
                background: `rgba(${GLOW}, 0.14)`,
                border: `1px solid rgba(${GLOW}, 0.32)`,
              }}
            >
              {eyebrow}
            </div>
          ) : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 76, lineHeight: 1.04, fontWeight: 600, letterSpacing: -2, maxWidth: 960 }}>
            One workspace for your whole team.
          </div>
          <div style={{ display: "flex", marginTop: 22, fontSize: 30, lineHeight: 1.35, fontWeight: 400, color: INK_2, maxWidth: 1024 }}>
            {"Chat, docs, tasks, whiteboards, calendar and calls, in one place."}
          </div>
        </div>
        <div style={{ display: "flex", gap: 14 }}>
          {MODULES.map(([name, hue]) => (
            <div
              key={name}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "14px 20px",
                borderRadius: 14,
                background: RAISED,
                boxShadow: "0 0 0 1px rgba(255, 255, 255, 0.07), 0 8px 24px rgba(0, 0, 0, 0.35)",
                fontSize: 24,
                fontWeight: 400,
              }}
            >
              <div style={{ display: "flex", width: 18, height: 18, borderRadius: 6, background: hue }} />
              {name}
            </div>
          ))}
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Inter", data: display, weight: 600, style: "normal" },
        { name: "Inter", data: text, weight: 400, style: "normal" },
      ],
    },
  );
}
