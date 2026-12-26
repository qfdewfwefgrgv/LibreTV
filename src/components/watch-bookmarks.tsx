'use client';

import { useId, useState, type FormEvent, type RefObject } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { formatTime } from '@/lib/utils';
import { upsertWatchBookmark, WATCH_BOOKMARK_LIMIT, WATCH_BOOKMARK_NOTE_LIMIT } from '@/lib/watch-bookmarks';
import type { PlayerPositionControls } from './player-shell';
import { useToast } from './toast';

export function WatchBookmarks({
  bookmarkKey,
  positionControlsRef,
}: {
  bookmarkKey: string;
  positionControlsRef: RefObject<PlayerPositionControls | null>;
}) {
  const { toast } = useToast();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const bookmarks = useLiveQuery(
    () => db.watchBookmarks.get(bookmarkKey).then((group) => group?.bookmarks ?? []).catch(() => null),
    [bookmarkKey],
  );

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const position = positionControlsRef.current?.getPosition();
    if (position == null) {
      toast('视频加载后即可记录片段书签', 'info');
      return;
    }

    setSaving(true);
    try {
      const saved = await db.transaction('rw', db.watchBookmarks, async () => {
        const group = await db.watchBookmarks.get(bookmarkKey);
        const next = upsertWatchBookmark(group?.bookmarks ?? [], position, note);
        if (!next) return false;
        await db.watchBookmarks.put({ key: bookmarkKey, bookmarks: next });
        return true;
      });
      if (saved) {
        setNote('');
        toast(`已记录 ${formatTime(position)}`, 'success');
      } else {
        toast(`每集最多保留 ${WATCH_BOOKMARK_LIMIT} 个书签，请先删除一个`, 'info');
      }
    } catch {
      toast('当前设备无法保存书签', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(seconds: number) {
    try {
      await db.transaction('rw', db.watchBookmarks, async () => {
        const group = await db.watchBookmarks.get(bookmarkKey);
        if (!group) return;
        const remaining = group.bookmarks.filter((bookmark) => bookmark.seconds !== seconds);
        if (remaining.length) await db.watchBookmarks.put({ key: bookmarkKey, bookmarks: remaining });
        else await db.watchBookmarks.delete(bookmarkKey);
      });
    } catch {
      toast('书签删除失败，请重试', 'error');
    }
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        className="btn-ghost btn-sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        片段书签{bookmarks?.length ? `（${bookmarks.length}）` : ''}
      </button>
      <div id={panelId} hidden={!open} className="mt-2 rounded-lg border border-line bg-surface-raised p-3">
        {bookmarks === null ? (
          <p className="text-sm text-muted">当前设备无法读取本地书签。</p>
        ) : (
          <>
            <form className="flex flex-wrap items-center gap-2" onSubmit={save}>
              <input
                className="min-w-32 flex-1 rounded-md border border-line bg-surface px-3 py-2 text-sm text-content"
                aria-label="片段备注（可选）"
                placeholder="片段备注（可选）"
                maxLength={WATCH_BOOKMARK_NOTE_LIMIT}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !bookmarks}>
                记录当前时间
              </button>
            </form>
            {bookmarks?.length === 0 && (
              <p className="mt-2 text-xs text-muted">书签仅保存在当前设备，点击时间即可跳转。</p>
            )}
            {bookmarks && bookmarks.length > 0 && (
              <ul className="mt-2 max-h-56 divide-y divide-line overflow-y-auto">
                {bookmarks.map(({ seconds, note: savedNote }) => (
                  <li key={seconds} className="flex items-center gap-2 py-1">
                    <button
                      type="button"
                      className="btn-ghost btn-sm min-w-0 flex-1 justify-start gap-2"
                      onClick={() => {
                        if (!positionControlsRef.current?.seek(seconds)) {
                          toast('当前视频暂时无法跳到这个时间点', 'info');
                        }
                      }}
                    >
                      <span className="shrink-0 font-medium tabular-nums text-accent">{formatTime(seconds)}</span>
                      {savedNote && <span className="truncate text-left">{savedNote}</span>}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm shrink-0 text-muted"
                      aria-label={`删除 ${formatTime(seconds)} 的书签`}
                      onClick={() => void remove(seconds)}
                    >
                      删除
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
