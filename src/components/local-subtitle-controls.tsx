'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { MAX_SUBTITLE_BYTES, parseLocalSubtitles, subtitleWebVtt } from '@/lib/local-subtitles';
import { useToast } from './toast';

export function LocalSubtitleControls({ onChange }: { onChange: (vtt: string | undefined) => void }) {
  const { toast } = useToast();
  const [file, setFile] = useState<{ name: string; cues: ReturnType<typeof parseLocalSubtitles> }>();
  const [offset, setOffset] = useState(0);
  const readVersion = useRef(0);
  useEffect(() => () => { readVersion.current++; }, []);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    const version = ++readVersion.current;
    if (!/\.(srt|vtt)$/i.test(selected.name) || selected.size > MAX_SUBTITLE_BYTES) {
      toast('请选择 2 MB 以内的 SRT 或 VTT 字幕文件', 'warning');
      return;
    }
    try {
      const bytes = await selected.arrayBuffer();
      if (version !== readVersion.current) return;
      const prefix = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
      const encoding = prefix[0] === 0xff && prefix[1] === 0xfe ? 'utf-16le'
        : prefix[0] === 0xfe && prefix[1] === 0xff ? 'utf-16be' : 'utf-8';
      const utf8 = new TextDecoder(encoding).decode(bytes);
      const raw = utf8.includes('\uFFFD') ? new TextDecoder('gb18030').decode(bytes) : utf8;
      const cues = parseLocalSubtitles(raw);
      if (!cues.length) {
        toast('字幕文件里没有可识别的时间轴', 'warning');
        return;
      }
      setFile({ name: selected.name, cues });
      setOffset(0);
      onChange(subtitleWebVtt(cues, 0));
    } catch {
      if (version === readVersion.current) toast('字幕文件读取失败', 'error');
    }
  };

  const adjust = (value: number) => {
    if (!file) return;
    const next = Math.min(60_000, Math.max(-60_000, value));
    setOffset(next);
    onChange(subtitleWebVtt(file.cues, next));
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-raised p-2 text-xs">
      <label className="btn-ghost btn-sm cursor-pointer focus-within:ring-2 focus-within:ring-accent">
        {file ? '更换字幕' : '导入字幕'}
        <input type="file" accept=".srt,.vtt" aria-label="本地字幕文件" className="sr-only" onChange={(event) => void upload(event)} />
      </label>
      {file ? (
        <>
          <span className="max-w-[16rem] truncate text-muted" title={file.name}>{file.name}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className="btn-ghost btn-sm" onClick={() => adjust(offset - 500)}>提前 0.5 秒</button>
            <output aria-live="polite" className="min-w-16 text-center tabular-nums">
              {offset === 0 ? '0 秒' : `${offset < 0 ? '提前' : '延后'} ${Math.abs(offset) / 1000} 秒`}
            </output>
            <button type="button" className="btn-ghost btn-sm" onClick={() => adjust(offset + 500)}>延后 0.5 秒</button>
            {offset !== 0 && <button type="button" className="btn-ghost btn-sm" onClick={() => adjust(0)}>重置</button>}
            <button type="button" className="btn-ghost btn-sm" onClick={() => {
              readVersion.current++;
              setFile(undefined);
              setOffset(0);
              onChange(undefined);
            }}>移除字幕</button>
          </div>
        </>
      ) : <span className="text-faint">SRT / VTT · 仅在此设备加载</span>}
    </div>
  );
}
