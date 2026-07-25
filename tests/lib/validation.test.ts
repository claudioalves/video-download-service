import { describe, it, expect } from 'vitest';
import {
  MAX_DURATION_SECONDS,
  validateUrl,
  validateTimeRange,
  validateDurationCap,
} from '../../lib/validation';

describe('validateUrl', () => {
  it('rejects empty string', () => {
    expect(validateUrl('')).toEqual({ valid: false, error: 'Informe um link.' });
  });

  it('rejects a non-URL string', () => {
    expect(validateUrl('not a url')).toEqual({ valid: false, error: 'Link inválido.' });
  });

  it('rejects a non-http(s) protocol', () => {
    expect(validateUrl('ftp://example.com/video')).toEqual({
      valid: false,
      error: 'O link deve começar com http:// ou https://.',
    });
  });

  it('accepts a valid https URL', () => {
    expect(validateUrl('https://youtube.com/watch?v=abc')).toEqual({ valid: true });
  });
});

describe('validateTimeRange', () => {
  it('rejects negative start', () => {
    expect(validateTimeRange(-1, 10, 100)).toEqual({
      valid: false,
      error: 'Tempo de início não pode ser negativo.',
    });
  });

  it('rejects end <= start', () => {
    expect(validateTimeRange(10, 10, 100)).toEqual({
      valid: false,
      error: 'Tempo de fim deve ser maior que o tempo de início.',
    });
  });

  it('rejects end beyond duration', () => {
    expect(validateTimeRange(0, 200, 100)).toEqual({
      valid: false,
      error: 'Tempo de fim excede a duração do vídeo.',
    });
  });

  it('accepts a valid range', () => {
    expect(validateTimeRange(0, 50, 100)).toEqual({ valid: true });
  });
});

describe('validateDurationCap', () => {
  it('accepts a video under the cap', () => {
    expect(validateDurationCap(3600)).toEqual({ valid: true });
  });

  it('rejects a video over the cap', () => {
    expect(validateDurationCap(MAX_DURATION_SECONDS + 1)).toEqual({
      valid: false,
      error: 'Este vídeo excede o limite de 2 horas suportado pelo serviço.',
    });
  });
});
