import { redirect } from "next/navigation"
import { app_home_path } from "@/types/paths"

// /app is Home's door: a server redirect, so there is no blank frame and no
// history entry of its own. It pushed Home from the browser until 8 Dec 2026,
// so Back from Home came here and was pushed on to Home again, a trap; every
// fallback notification and a call door's "Go home" open on this address
// (UX-REVIEW 7 Dec A25).
export default function App() {
  redirect(app_home_path)
}
