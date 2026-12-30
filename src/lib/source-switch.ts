import type { SearchResultItem, VideoDetail } from './types';

function comparableTitle(title: string): string {
  return title.normalize('NFKC').trim().toLowerCase()
    .replace(/(?:\s+|[\[(])(?:4k|(?:2160|1440|1080|720|480)p|fhd|hd|超清|高清)[\s\])]*$/i, '')
    .replace(/\s+/g, '');
}

export function pickSwitchTitle(
  title: string, year: string | undefined, hits: SearchResultItem[],
): SearchResultItem | undefined {
  const key = comparableTitle(title);
  const sameTitle = hits.filter((item) =>
    comparableTitle(item.name) === key && (!year || !item.year || item.year === year));
  return sameTitle.find((item) => year && item.year === year) ?? sameTitle[0];
}

function episodeNumber(label: string | undefined): number | null {
  const match = label?.normalize('NFKC').trim().match(/^(?:第\s*|EP\.?\s*)?(\d{1,4})(?:\s*[集话話])?$/i);
  return match ? Number(match[1]) : null;
}

export function findSwitchEpisode(
  detail: Pick<VideoDetail, 'episodes' | 'episodeLabels'>, currentIndex: number, currentLabel?: string,
): { index: number; url: string } | undefined {
  if (!Number.isInteger(currentIndex) || currentIndex < 0) return;
  const number = episodeNumber(currentLabel);
  const labels = detail.episodeLabels?.map(episodeNumber);
  const index = number !== null && labels?.some((value) => value !== null)
    ? labels.indexOf(number) : currentIndex;
  const url = detail.episodes[index];
  if (url) return { index, url };
}
