import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu"

/**
 * A language menu's choices, the same in captions' "Captions in" and a
 * transcript's Translate (zoom-05 C2): Original, then each language offered.
 */
export function LanguageRadios({ value, languages, onPick }: { value: string | null; languages: readonly string[]; onPick: (lang: string | null) => void }) {
    return (
        <DropdownMenuRadioGroup value={value ?? ""} onValueChange={(next) => onPick(next || null)}>
            <DropdownMenuRadioItem value="">Original</DropdownMenuRadioItem>
            {languages.map((name) => (
                <DropdownMenuRadioItem key={name} value={name}>
                    {name}
                </DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
    )
}
