import axiosInstance from "@/lib/axiosInstance"
import { AiPost } from "@/services/endpoints/ai"

// Its own module, not services/aiService: only the AI edition's captions
// (components/ai/captionsTranslateAddOn) read it, and the post pages that
// read aiService have no bytes to spare (zoom-05 C2 FIX, F-B).
// translateTexts translates caption lines (meet-06) in one request: the same
// order back, and the model that wrote them. Refusals reject, for the caller to read.
export async function translateTexts(texts: string[], targetLanguage: string): Promise<{ translations: string[]; model: string }> {
    const res = await axiosInstance.post(AiPost.AITranslate, { texts, target_language: targetLanguage })
    return { translations: (res.data?.data?.translations as string[]) ?? [], model: (res.data?.data?.model as string) || "" }
}
