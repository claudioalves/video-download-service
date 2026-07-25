export const MAX_DURATION_SECONDS = 2 * 60 * 60;

export function validateUrl(url: string): { valid: boolean; error?: string } {
  if (!url || url.trim().length === 0) {
    return { valid: false, error: 'Informe um link.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { valid: false, error: 'Link inválido.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'O link deve começar com http:// ou https://.' };
  }
  return { valid: true };
}

export function validateTimeRange(
  startSeconds: number,
  endSeconds: number,
  durationSeconds: number,
): { valid: boolean; error?: string } {
  if (startSeconds < 0) {
    return { valid: false, error: 'Tempo de início não pode ser negativo.' };
  }
  if (endSeconds <= startSeconds) {
    return { valid: false, error: 'Tempo de fim deve ser maior que o tempo de início.' };
  }
  if (endSeconds > durationSeconds) {
    return { valid: false, error: 'Tempo de fim excede a duração do vídeo.' };
  }
  return { valid: true };
}

export function validateDurationCap(durationSeconds: number): { valid: boolean; error?: string } {
  if (durationSeconds > MAX_DURATION_SECONDS) {
    return {
      valid: false,
      error: 'Este vídeo excede o limite de 2 horas suportado pelo serviço.',
    };
  }
  return { valid: true };
}
