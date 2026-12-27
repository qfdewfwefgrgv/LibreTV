import { filterAdultResults, filterRelevantResults } from './cms-parser';
import { rankSearchResults } from './search-rank';
import type { SearchResponse, SourceSearchOutcome } from './types';

export function aggregateSearchOutcomes(
  outcomes: SourceSearchOutcome[], wd: string, filterAdult: boolean,
): SearchResponse {
  const seen = new Set<string>();
  const unique = outcomes.flatMap((outcome) => outcome.list).filter((item) => {
    const key = JSON.stringify([item.sourceKey, item.vodId]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const relevant = filterRelevantResults(filterAdultResults(unique, filterAdult), wd);
  return {
    list: rankSearchResults(relevant, wd),
    failures: outcomes.filter((outcome) => !outcome.ok).map((outcome) => ({
      sourceKey: outcome.sourceKey, error: outcome.error || '请求失败', timedOut: outcome.timedOut,
    })),
  };
}
