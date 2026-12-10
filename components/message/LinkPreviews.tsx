"use client"

// chat P4: a message's link cards. Only this web-link test loads first; the cards come lazily.

import axiosInstance from "@/lib/axiosInstance"
import { lazyPart } from "@/lib/lazy/lazyPart"
import type { PreviewApi, PreviewsOf } from "@/components/message/linkPreviewsBody"

const body = lazyPart<PreviewsOf & { api: PreviewApi }>(() => import("@/components/message/linkPreviewsBody").then((m) => m.default))

export const LinkPreviews = (p: PreviewsOf) => (/href=["']?https?:/i.test(p.text) ? <body.Part {...p} api={axiosInstance} /> : null)
