"use client"

// Which customer asked (linear-25): one of the workspace's customers, found by
// name or domain, or a new one by the name typed (the server keeps one
// customer a domain, so a new name on a known domain is that customer). The
// one picker for every way a request is added: the task panel's own form and
// the "Add as a request" dialog. Its list is read when it first opens.

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ErrorState } from "@/components/ui/error-state"
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { listCustomers, type Customer } from "@/lib/customers/requests"
import { Plus } from "@/lib/icons"

/** A listed customer, or a new one by its name. */
export type PickedCustomer = Customer | { name: string; isNew: true }

/** What an add sends for the customer picked: its id, or the new one's name and domain. */
export function customerOf(c: PickedCustomer, domain: string): { customerID: string } | { newCustomer: { name: string; domain?: string } } {
  return "isNew" in c ? { newCustomer: { name: c.name, domain: domain.trim() || undefined } } : { customerID: c.id }
}

export function CustomerPick({
  value,
  onChange,
  domain,
  onDomainChange,
}: {
  value: PickedCustomer | null
  onChange: (c: PickedCustomer) => void
  /** A new customer's domain, asked for under the picker once a new name is picked. */
  domain: string
  onDomainChange: (domain: string) => void
}) {
  const [open, setOpen] = React.useState(false)
  const [customers, setCustomers] = React.useState<Customer[] | null>(null)
  // A failed read stays unread, said with Try again (UX review A27): an empty list said "No customer by that name."
  // and offered every typed name as a new customer, a duplicate of one that is there.
  const [failed, setFailed] = React.useState(false)
  const [tries, setTries] = React.useState(0)
  const [query, setQuery] = React.useState("")

  React.useEffect(() => {
    if (!open || customers) return
    let live = true
    listCustomers()
      .then((list) => live && setCustomers(list))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [open, customers, tries])

  const typed = query.trim()
  return (
    <>
      <Combobox open={open} onOpenChange={setOpen}>
        <ComboboxTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="justify-start font-normal" aria-label="Customer">
            {value ? value.name : <span className="text-ink-3">Which customer asked?</span>}
          </Button>
        </ComboboxTrigger>
        <ComboboxContent label="A customer" className="w-72">
          <ComboboxInput placeholder="Find or add a customer" value={query} onValueChange={setQuery} />
          <ComboboxList>
            <ComboboxEmpty>
              {failed ? (
                <ErrorState
                  compact
                  subject="the customers"
                  onRetry={() => {
                    setFailed(false)
                    setTries((n) => n + 1)
                  }}
                  className="px-2"
                />
              ) : customers ? (
                "No customer by that name."
              ) : (
                "Loading…"
              )}
            </ComboboxEmpty>
            <ComboboxGroup>
              {customers?.map((c) => (
                <ComboboxItem key={c.id} value={`${c.name} ${c.domain ?? ""} ${c.id}`} onSelect={() => onChange(c)}>
                  <span className="truncate">{c.name}</span>
                  {c.domain && <span className="ml-1.5 truncate text-meta text-ink-3">{c.domain}</span>}
                </ComboboxItem>
              ))}
            </ComboboxGroup>
            {typed && customers && !customers.some((c) => c.name.toLowerCase() === typed.toLowerCase()) && (
              // Drawn whatever the filter, in a group of its own (the menu, cmdk, hides a group it filtered empty):
              // it is the query itself, and the menu trims a row's words but not the query, so a name typed with a
              // space after it hid its own "Add" row.
              <ComboboxGroup forceMount>
                <ComboboxItem value={`new ${typed}`} forceMount onSelect={() => onChange({ name: typed, isNew: true })}>
                  <Plus className="mr-1.5 size-3.5" aria-hidden />
                  <span className="truncate">Add “{typed}” as a customer</span>
                </ComboboxItem>
              </ComboboxGroup>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {value && "isNew" in value && (
        <Input aria-label="Their domain" placeholder="Their domain, like acme.com (optional)" value={domain} onChange={(e) => onDomainChange(e.target.value)} />
      )}
    </>
  )
}
