import { format, parseISO } from "date-fns";
import { CalendarIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
export function FinanceDatePicker({ value, onChange, label }: { value: string; onChange: (s: string) => void; label: string }) {
  return <Popover><PopoverTrigger asChild><Button aria-label={label} variant="outline" className="justify-start font-normal"><CalendarIcon className="size-4" />{format(parseISO(value), "dd MMM yyyy")}</Button></PopoverTrigger><PopoverContent align="start" className="w-auto p-0"><Calendar mode="single" selected={parseISO(value)} defaultMonth={parseISO(value)} onSelect={(d) => d && onChange(format(d, "yyyy-MM-dd"))} className="pointer-events-auto" captionLayout="dropdown" /></PopoverContent></Popover>;
}