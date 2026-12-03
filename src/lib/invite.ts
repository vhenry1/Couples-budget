/** Shows a 10-character invite code as two groups of 5 for reading aloud. */
export function formatInviteCode(code: string): string {
  return code.length === 10 ? `${code.slice(0, 5)}-${code.slice(5)}` : code;
}
