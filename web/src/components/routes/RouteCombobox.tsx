import { useState } from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

type Props = {
  labels: string[]
  value: number | null
  onChange: (r: number | null) => void
  placeholder?: string
}

// Searchable route picker: type a number or a place name.
export function RouteCombobox({ labels, value, onChange, placeholder = 'All routes' }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} aria-label="Route" className="w-full justify-between font-normal sm:w-80">
          <span className={cn('truncate', value == null && 'text-muted-foreground')}>
            {value == null ? placeholder : labels[value]}
          </span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(90vw,24rem)] p-0" align="start">
        <Command>
          <CommandInput placeholder="Type a route number or a place…" />
          <CommandList>
            <CommandEmpty>No route found.</CommandEmpty>
            <CommandGroup>
              {value != null && (
                <CommandItem value="__all__" onSelect={() => { onChange(null); setOpen(false) }}>
                  Show all routes
                </CommandItem>
              )}
              {labels.map((l, i) => (
                <CommandItem key={l} value={l} onSelect={() => { onChange(i); setOpen(false) }}>
                  <Check className={cn('mr-1', value === i ? 'opacity-100' : 'opacity-0')} />
                  <span className="truncate">{l}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
