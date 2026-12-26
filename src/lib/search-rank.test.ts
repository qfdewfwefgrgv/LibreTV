import { describe, expect, it } from 'vitest';
import type { SearchResultItem } from './types';
import {
  filterSearchGroups,
  isShortDramaItem,
  parseVodYear,
  queryRequestsClassicEra,
  rankSearchResults,
} from './search-rank';

function item(overrides: Partial<SearchResultItem> & { name: string }): SearchResultItem {
  return {
    sourceKey: overrides.sourceKey ?? 's1',
    sourceName: overrides.sourceName ?? '非凡资源',
    vodId: overrides.vodId ?? overrides.name,
    name: overrides.name,
    typeName: overrides.typeName ?? '剧情片',
    year: overrides.year,
    remarks: overrides.remarks ?? 'HD国语',
  };
}

describe('search-rank', () => {
  it('解析有效四位年份，忽略异常值', () => {
    expect(parseVodYear('2025')).toBe(2025);
    expect(parseVodYear('1983年')).toBe(1983);
    expect(parseVodYear('未知')).toBeNull();
    expect(parseVodYear(undefined)).toBeNull();
  });

  it('识别微短剧和衍生花絮，不误伤院线电影与正剧', () => {
    expect(isShortDramaItem({ name: '哪吒之爹味李靖', typeName: '短剧', remarks: '已完结' })).toBe(true);
    expect(isShortDramaItem({ name: '哪吒归来', typeName: '古装仙侠', remarks: '第41-60集完结' })).toBe(true);
    expect(isShortDramaItem({ name: '哪吒之魔童闹海', typeName: '动漫电影', remarks: '正片' })).toBe(false);
    expect(isShortDramaItem({ name: '哪吒降妖记', typeName: '国产剧', remarks: '已完结' })).toBe(false);
  });

  it('搜「哪吒」时把 2025《哪吒之魔童闹海》排到首位，老片与微短剧沉底', () => {
    const raw: SearchResultItem[] = [
      item({ name: '哪吒', year: '1983', typeName: '剧情片', sourceKey: 's1' }),
      item({ name: '哪吒', year: '1974', typeName: '动作片', sourceKey: 's2' }),
      item({ name: '不破不立——哪吒之魔童闹海幕后纪录片', year: '2025', typeName: '动漫电影', sourceKey: 's1' }),
      item({ name: '莲花童子哪吒', year: '1999', typeName: '国产剧', sourceKey: 's1' }),
      item({ name: '哪吒传奇', year: '2003', typeName: '国产动漫', sourceKey: 's1' }),
      item({ name: '哪吒大闹天宫', year: '1957', typeName: '动作片', sourceKey: 's1' }),
      item({ name: '哪吒附体后！我成全村的希望', year: '2025', typeName: '短剧', remarks: '已完结', sourceKey: 's1' }),
      item({ name: '哪吒之爹味李靖', year: '2025', typeName: '短剧', remarks: '已完结', sourceKey: 's1' }),
      item({ name: '哪吒之魔童降世', year: '2019', typeName: '剧情片', sourceKey: 's1' }),
      item({ name: '哪吒之魔童降世', year: '2019', typeName: '剧情片', sourceKey: 's2' }),
      item({ name: '哪吒之魔童闹海', year: '2025', typeName: '动漫电影', sourceKey: 's1' }),
      item({ name: '哪吒之魔童闹海', year: '2025', typeName: '动漫电影', sourceKey: 's2' }),
      item({ name: '哪吒之魔童闹海', year: '2025', typeName: '动漫电影', sourceKey: 's3' }),
    ];

    const ranked = rankSearchResults(raw, '哪吒', 2026);
    expect(ranked[0]?.name).toBe('哪吒之魔童闹海');
    const names = [...new Set(ranked.map((r) => `${r.name}(${r.year})`))];
    const indexNezha2 = names.indexOf('哪吒之魔童闹海(2025)');
    const indexNezha1 = names.indexOf('哪吒之魔童降世(2019)');
    const indexOld1983 = names.indexOf('哪吒(1983)');
    const indexShort = names.indexOf('哪吒之爹味李靖(2025)');
    expect(indexNezha2).toBe(0);
    expect(indexNezha1).toBeLessThan(indexOld1983);
    expect(indexNezha1).toBeLessThan(indexShort);
  });

  it('无年份条目仍保持精确命中置顶', () => {
    const ranked = rankSearchResults(
      [
        item({ name: '测试剧外传', sourceKey: 's1' }),
        item({ name: '测试剧', sourceKey: 's1' }),
      ],
      '测试剧',
      2026
    );
    expect(ranked[0]?.name).toBe('测试剧');
  });

  it('默认筛选掉 80/90/00 年代老片和微短剧，全部是老片时自动放开不清空', () => {
    const groups = [
      { name: '哪吒之魔童闹海', year: '2025', typeName: '动漫电影', items: [item({ name: '哪吒之魔童闹海', year: '2025', typeName: '动漫电影' })] },
      { name: '哪吒之爹味李靖', year: '2025', typeName: '短剧', items: [item({ name: '哪吒之爹味李靖', year: '2025', typeName: '短剧' })] },
      { name: '哪吒', year: '1983', typeName: '剧情片', items: [item({ name: '哪吒', year: '1983', typeName: '剧情片' })] },
      { name: '莲花童子哪吒', year: '1999', typeName: '国产剧', items: [item({ name: '莲花童子哪吒', year: '1999', typeName: '国产剧' })] },
      { name: '哪吒传奇', year: '2003', typeName: '国产动漫', items: [item({ name: '哪吒传奇', year: '2003', typeName: '国产动漫' })] },
    ];

    const res = filterSearchGroups(groups, { wd: '哪吒', era: 'recent15', hideShortDrama: true, nowYear: 2026 });
    expect(res.filtered.map((g) => g.name)).toEqual(['哪吒之魔童闹海']);
    expect(res.hiddenOldCount).toBe(3);
    expect(res.hiddenShortCount).toBe(1);
    expect(res.autoRelaxedEra).toBe(false);

    // 搜索本身是老片（全在 2010 前）时自动放开，不返回空
    const classicOnly = [
      { name: '霸王别姬', year: '1993', typeName: '剧情片', items: [item({ name: '霸王别姬', year: '1993' })] },
    ];
    const relaxed = filterSearchGroups(classicOnly, { wd: '霸王别姬', era: 'recent15', hideShortDrama: true, nowYear: 2026 });
    expect(relaxed.filtered).toHaveLength(1);
    expect(relaxed.autoRelaxedEra).toBe(true);

    // 显式搜年代词时自动放开
    expect(queryRequestsClassicEra('哪吒 1979')).toBe(true);
    expect(queryRequestsClassicEra('90年代香港电影')).toBe(true);
    expect(queryRequestsClassicEra('哪吒')).toBe(false);
  });
});
