import { Button, Field, inputClass } from "./kit.tsx";

/** `datetime-local` wants local time without a zone. */
export const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const later = (f: (d: Date) => void) => { const d = new Date(); d.setHours(9, 0, 0, 0); f(d); return localInput(d); };
export const inAMonth = () => later((d) => d.setMonth(d.getMonth() + 1));
const PRESETS: [string, () => string][] = [
  ["1 week", () => later((d) => d.setDate(d.getDate() + 7))],
  ["1 month", inAMonth],
  ["1 year", () => later((d) => d.setFullYear(d.getFullYear() + 1))],
];

export function OpensAt({ value, onChange, error, hint }: { value: string; onChange: (v: string) => void; error?: string | undefined; hint?: string }) {
  return (
    <div className="grid gap-2">
      <Field label="Opens" error={error} hint={hint}>
        {(p) => <input {...p} type="datetime-local" className={inputClass} value={value} min={localInput(new Date())} onChange={(e) => onChange(e.target.value)} />}
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map(([label, make]) => <Button key={label} size="sm" onClick={() => onChange(make())}>{label}</Button>)}
      </div>
    </div>
  );
}
