import type { Match } from '../types';

/**
 * Splits a cricket score into the headline and its detail, so long scores don't squeeze the team name:
 * "52/4 (9.4/20 ov, target 189)" -> ["52/4", "9.4/20 ov, target 189"]. Football scores have no detail.
 */
export function splitScore(score: string): [headline: string, detail: string] {
  const i = score.lastIndexOf(' (');
  if (i < 0 || !score.endsWith(')')) return [score, ''];
  return [score.slice(0, i), score.slice(i + 2, -1)];
}

/**
 * The line under the teams. Upcoming matches show their start ("Sun, 14 Dec, 17:30"), unless that time
 * has passed: then the match is delayed and the source's text ("Starts at 09:30 local time") says more.
 */
export function statusLine(m: Match, now = Date.now()): string {
  const start = Date.parse(m.start);
  if (m.state !== 'pre' || start <= now) return m.status;
  return new Date(start).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Stand-in for a missing logo when ESPN gives no abbreviation either: the first letters of the first two words (skipping "&" and numbers), "Real Ávila" → "RÁ". */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word))
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toUpperCase();
}
