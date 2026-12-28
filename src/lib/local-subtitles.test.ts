import { expect, it } from 'vitest';
import { parseLocalSubtitles, subtitleWebVtt } from './local-subtitles';

it('converts BOM and Windows SRT timestamps and clamps cues moved before playback', () => {
  const cues = parseLocalSubtitles('\uFEFF1\r\n00:00:00,250 --> 00:00:00,900\r\nOne\r\n\r\n2\r\n00:00:00,950 --> 00:00:02,500\r\nTwo');
  expect(subtitleWebVtt(cues, -1000)).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nTwo\n');
});

it('retimes numbered WebVTT cues and preserves positioning settings', () => {
  const cues = parseLocalSubtitles('WEBVTT\n\nNOTE comment\n\n3\n00:02.300 --> 00:03.600 line:20%\nA\nB\n\ninvalid');
  expect(subtitleWebVtt(cues, 500)).toBe('WEBVTT\n\n00:00:02.800 --> 00:00:04.100 line:20%\nA\nB\n');
});
