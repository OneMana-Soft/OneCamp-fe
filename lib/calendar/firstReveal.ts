import { useEffect, type RefObject } from "react"

export function useFirstReveal(host: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const t = setTimeout(() => host.current?.removeAttribute("data-reveal"), 600)
    return () => clearTimeout(t)
  }, [host])
}
