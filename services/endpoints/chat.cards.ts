// The chat area's card slice: a press on a card's button or select (business/Cards), from a command's answer in a
// conversation or the corner host's lazy card (components/command/HostedCard). A slice of its own
// (services/endpoints/<area>.<slice>.ts, V-305): ChatPost loads in most chunks, and the corner's card loads only
// when a card arrives.
export enum CardRoutes {
  PressCard = "/cards/act",
}
