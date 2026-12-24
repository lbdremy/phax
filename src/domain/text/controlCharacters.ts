// Terminal output must not carry characters a terminal acts on. This is the set text-mode
// output drops: C0 controls except newline and tab, DEL, C1 controls and the bidi controls.
// One linear pass over the text; no quantified group.

/** Whether a code unit is one the terminal would act on, or that reorders what is shown. */
function isControl(code: number): boolean {
  if (code <= 0x1f) return code !== 0x0a && code !== 0x09;
  if (code >= 0x7f && code <= 0x9f) return true;
  if (code === 0x061c || code === 0x200e || code === 0x200f) return true;
  return (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
}

/** `text` without its control characters, every other character kept in order. */
export function stripControlCharacters(text: string): string {
  let out = "";
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (isControl(text.charCodeAt(i))) {
      out += text.slice(from, i);
      from = i + 1;
    }
  }
  return from === 0 ? text : out + text.slice(from);
}
