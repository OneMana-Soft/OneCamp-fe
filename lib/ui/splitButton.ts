/**
 * A split primary's chevron half ("New doc ▾", "New table ▾"): flush to the
 * main half, with a hairline of the label's colour between them, so the two
 * read as one button with a second way in (components/doc/NewDocButton,
 * app/app/tables). The main half takes `rounded-r-none`; their row stretches
 * both, so on a touch screen the chevron is a full 44 px target and the main
 * half matches its height.
 */
export const splitMoreClass =
  "rounded-l-none border-l border-[color-mix(in_oklab,var(--on-brand,var(--brand-foreground))_24%,transparent)] px-1.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
