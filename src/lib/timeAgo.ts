/** "just now", "5 minutes ago", "2 hours ago", "3 days ago". */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const mins = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'just now';
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (mins < 60) return plural(mins, 'minute');
  if (mins < 48 * 60) return plural(Math.floor(mins / 60), 'hour');
  return plural(Math.floor(mins / 1440), 'day');
}
