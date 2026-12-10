import type { SVGProps } from "react"

/**
 * Time off's mark: a low sun on the horizon, drawn in the text's colour. Hidden
 * from a screen reader beside its words; `label` names it where it stands alone
 * (a due date), to a screen reader and, as its title, to a pointer. Its own
 * small module, so only a surface that shows away ships it.
 */
export function AwayMark({ label, ...rest }: SVGProps<SVGSVGElement> & { label?: string }) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true as const }
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" {...rest} {...a11y}>
      {label && <title>{label}</title>}
      <path d="M2 11.5h12M4.5 11.5a3.5 3.5 0 0 1 7 0M8 4.5V6M11.9 7.6l1.05-1.05M4.1 7.6 3.05 6.55M5.5 14h5" />
    </svg>
  )
}
