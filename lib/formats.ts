export interface VideoFormat {
  id: string;
  label: string;
  selector: string;
}

export interface AudioFormat {
  id: string;
  label: string;
  audioFormat: string;
}

export const VIDEO_FORMATS: VideoFormat[] = [
  {
    id: 'video-best',
    label: 'Melhor qualidade (MP4)',
    selector: 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/b[ext=mp4]',
  },
  {
    id: 'video-1080p',
    label: '1080p (MP4)',
    selector: 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/b',
  },
  {
    id: 'video-720p',
    label: '720p (MP4)',
    selector: 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/b',
  },
  {
    id: 'video-480p',
    label: '480p (MP4)',
    selector: 'bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/b',
  },
];

export const AUDIO_FORMATS: AudioFormat[] = [
  { id: 'audio-mp3', label: 'MP3', audioFormat: 'mp3' },
  { id: 'audio-m4a', label: 'M4A', audioFormat: 'm4a' },
];

export function findVideoFormat(id: string): VideoFormat | undefined {
  return VIDEO_FORMATS.find((f) => f.id === id);
}

export function findAudioFormat(id: string): AudioFormat | undefined {
  return AUDIO_FORMATS.find((f) => f.id === id);
}

export function validateFormatId(
  mediaType: 'video' | 'audio',
  formatId: string,
): { valid: boolean; error?: string } {
  const found = mediaType === 'video' ? findVideoFormat(formatId) : findAudioFormat(formatId);
  if (!found) return { valid: false, error: 'Formato inválido.' };
  return { valid: true };
}
