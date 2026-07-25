import { describe, it, expect } from 'vitest';
import { VIDEO_FORMATS, AUDIO_FORMATS, findVideoFormat, findAudioFormat, validateFormatId } from '../../lib/formats';

describe('formats', () => {
  it('exposes 4 curated video formats', () => {
    expect(VIDEO_FORMATS).toHaveLength(4);
    expect(VIDEO_FORMATS.map((f) => f.id)).toEqual([
      'video-best',
      'video-1080p',
      'video-720p',
      'video-480p',
    ]);
  });

  it('exposes 2 curated audio formats', () => {
    expect(AUDIO_FORMATS.map((f) => f.id)).toEqual(['audio-mp3', 'audio-m4a']);
  });

  it('finds a video format by id', () => {
    expect(findVideoFormat('video-720p')?.label).toBe('720p (MP4)');
  });

  it('returns undefined for unknown video format id', () => {
    expect(findVideoFormat('nope')).toBeUndefined();
  });

  it('finds an audio format by id', () => {
    expect(findAudioFormat('audio-mp3')?.audioFormat).toBe('mp3');
  });

  it('validates a known format id', () => {
    expect(validateFormatId('video', 'video-1080p')).toEqual({ valid: true });
  });

  it('rejects an unknown format id', () => {
    expect(validateFormatId('audio', 'audio-wav')).toEqual({
      valid: false,
      error: 'Formato inválido.',
    });
  });

  it('rejects a video format id when mediaType is audio', () => {
    expect(validateFormatId('audio', 'video-best')).toEqual({
      valid: false,
      error: 'Formato inválido.',
    });
  });
});
