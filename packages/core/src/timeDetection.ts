export interface DetectedOpenTime {
  /** Original page text that matched. */
  raw: string;
  /** Local-time epoch millis. Year inferred from `now` when the page omits it. */
  at: number;
  /** True when a date and clock time were explicit. */
  hasYear: boolean;
}

const DEADLINE_CONTEXT = /(截止|截至|结束|过期|到期|关闭)[^。；;\n]{0,8}$/;

function to24Hour(hour: number, marker?: string): number {
  if (!marker) return hour;
  if (/下午|晚上|傍晚|PM/i.test(marker)) return hour < 12 ? hour + 12 : hour;
  if (/上午|凌晨|早上|AM/i.test(marker)) return hour === 12 ? 0 : hour;
  return hour;
}

/**
 * Find a collection OPEN time in visible page text. Only explicit clock times
 * near 开始/开放 are accepted. Work times, deadlines, date-only labels and
 * approximate phrases like "上午9点" are ignored; the user can always edit.
 */
export function detectOpenTimes(text: string, now: number, defaultYear?: number): DetectedOpenTime[] {
  const out: DetectedOpenTime[] = [];
  const normalized = text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
  const baseYear = defaultYear ?? new Date(now).getFullYear();
  const push = (raw: string, at: number, hasYear: boolean) => {
    if (!Number.isFinite(at)) return;
    const t = new Date(at);
    if (Number.isNaN(t.getTime()) || t.getFullYear() < 2000 || t.getFullYear() > 2100) return;
    if (!out.some(x => x.at === at)) out.push({ raw: raw.replace(/\s+/g, ' ').trim(), at, hasYear });
  };

  // Match the entire date once so an invalid full date cannot be
  // reinterpreted as a yearless date. Preserve seconds for timed forms.
  const dateTime = /(?<!\d)(?:(\d{4})\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?\s*(上午|下午|晚上|傍晚|凌晨|早上)?\s*(\d{1,2})\s*[:：]\s*(\d{2})(?:[:：](\d{2}))?(?![\d:：])(?:[ \t]*(开始|开放))?/g;
  for (const m of normalized.matchAll(dateTime)) {
    const prefix = normalized.slice(Math.max(0, m.index - 24), m.index);
    if (DEADLINE_CONTEXT.test(prefix) || /(?:工作|活动|上班|会议)(?:开始|开放)?(?:时间)?[：:\s]*$/.test(prefix)) continue;
    if (!m[8] && !/(?:开始|开放)(?:收集|填写|答题|报名)?(?:时间)?[：:\s]*$/.test(prefix)) continue;
    const mo = +m[2]!, day = +m[3]!, hour = to24Hour(+m[5]!, m[4]);
    const minute = +m[6]!, second = Number(m[7] || 0);
    if (mo < 1 || mo > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) continue;
    const year = m[1] ? +m[1] : baseYear;
    for (let offset = 0; offset <= (m[1] ? 0 : 4); offset++) {
      const date = new Date(year + offset, mo - 1, day, hour, minute, second);
      if (date.getMonth() !== mo - 1 || date.getDate() !== day) continue;
      if (!m[1] && date.getTime() < now) continue;
      push(m[0], date.getTime(), !!m[1]);
      break;
    }
  }
  return out;
}
