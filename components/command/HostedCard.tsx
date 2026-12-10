"use client"

// A late answer's card in the corner host (GlobalCommandHost): the card, and a
// press on it through the server's check (services/cardPressService pressCard,
// POST /cards/act with the card's sealed token). It is the host's lazy part,
// so the press, like the card, loads only when a card arrives, never with the
// first screen (app/firstLoad.test.ts). Until 8 Dec 2026 the host drew an
// app's late answer with every button dead: it passed the card no press.

import React, { useState } from "react"
import BlockKitCard from "./BlockKitCard"
import { pressCard } from "@/services/cardPressService"
import { useToast } from "@/hooks/use-toast"
import { saysWriteFailure } from "@/lib/http/writeSaid"
import { apiErrorMessage } from "@/lib/utils/apiError"
import type { BlockElement, CommandResponse } from "@/types/command"

export interface HostedCardProps {
  response: CommandResponse
  /** An answer at once: the card to show instead. An app's comes later, over MQTT, and replaces it there. */
  onReplace: (next: CommandResponse) => void
}

export default function HostedCard({ response, onReplace }: HostedCardProps) {
  const { toast } = useToast()
  // The press made on this card, held until the card changes: an app answers
  // later (nothing at once), and the card says Sent until that answer takes its place.
  const [press, setPress] = useState<{ on: CommandResponse; action: string; sent: boolean } | null>(null)
  const held = press?.on === response ? press : null
  const token = response.card_token
  const pressOn = async (el: BlockElement) => {
    if (!token || held) return
    setPress({ on: response, action: el.action_id, sent: false })
    try {
      const next = await pressCard(token, el.action_id, el.value)
      if (!next) setPress({ on: response, action: el.action_id, sent: true })
      else if ((next.blocks && next.blocks.length > 0) || next.text) onReplace(next)
      else setPress(null)
    } catch (error) {
      saysWriteFailure(error)
      // Why, in the server's words: an expired card says to run the command again.
      toast({ variant: "destructive", title: "Action failed", description: apiErrorMessage(error) || undefined })
      setPress(null)
    }
  }
  return (
    <BlockKitCard
      blocks={response.blocks ?? []}
      // Pressable only as the server sealed it: no token, its controls say why they can't be used.
      onAction={token ? (el) => void pressOn(el) : undefined}
      busyActionId={held?.action}
      sent={held?.sent}
      // The corner card is the frame: the card sits in it flat.
      className="border-0 bg-transparent p-0 shadow-none"
    />
  )
}
