export const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024;

interface SubtitleCue {
  from: number;
  to: number;
  settings: string;
  text: string;
}

const TIMESTAMP = '(?:\\d{2,}:)?[0-5]\\d:[0-5]\\d[.,]\\d{3}';
const TIMING = new RegExp(`^(${TIMESTAMP})\\s+-->\\s+(${TIMESTAMP})([ \\t].*)?$`);

function milliseconds(timestamp: string): number {
  return Math.round(timestamp.replace(',', '.').split(':').reduce((value, part) => value * 60 + Number(part), 0) * 1000);
}

export function parseLocalSubtitles(raw: string): SubtitleCue[] {
  const input = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  const blocks = input.split(/\n[ \t]*\n/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    if (/^(WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
    const lines = block.split('\n');
    const timingLine = lines[0].includes('-->') ? 0 : 1;
    const match = lines[timingLine]?.match(TIMING);
    if (!match) continue;
    const from = milliseconds(match[1]);
    const to = milliseconds(match[2]);
    const text = lines.slice(timingLine + 1).join('\n').trim();
    if (!Number.isSafeInteger(to) || to <= from || !text) continue;
    cues.push({ from, to, settings: match[3]?.trim() ?? '', text });
  }
  return cues.sort((a, b) => a.from - b.from);
}

function vttTimestamp(ms: number): string {
  const clock = [Math.floor(ms / 3_600_000), Math.floor(ms / 60_000) % 60, Math.floor(ms / 1000) % 60];
  return `${clock.map((part) => String(part).padStart(2, '0')).join(':')}.${String(ms % 1000).padStart(3, '0')}`;
}

export function subtitleWebVtt(cues: SubtitleCue[], offsetMs: number): string {
  const offset = Math.round(offsetMs);
  const blocks = cues.filter((cue) => cue.to + offset > 0).map(({ from, to, text, settings }) => {
    const timing = `${vttTimestamp(Math.max(0, from + offset))} --> ${vttTimestamp(to + offset)}`;
    return `${timing}${settings ? ` ${settings}` : ''}\n${text}`;
  });
  return ['WEBVTT', ...blocks].join('\n\n') + '\n';
}
