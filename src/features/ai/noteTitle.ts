/** `Plan.md` → `Plan` (the notes service wants a title, not a file name). */
export function stripMdExtension(name: string): string {
  return name.replace(/\.md$/i, '');
}
