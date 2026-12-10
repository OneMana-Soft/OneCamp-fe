import { toast } from "@/hooks/use-toast"
import { saysWriteFailure } from "@/lib/http/writeSaid"
import { getMyModels, setMyModel } from "@/services/aiModelService"
import type { AiModelClient } from "@/components/ai/AiModelPicker"

/** The app's model choice for AiModelPicker: the member's models and choice from the server, a failed change toasted. */
export const aiModelClient: AiModelClient = {
  models: getMyModels,
  choose: setMyModel,
  failed: (error) => {
    saysWriteFailure(error)
    toast({ title: "Error", description: "Couldn't change the model", variant: "destructive" })
  },
}
