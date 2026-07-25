import { describe, it, expect } from 'vitest';
import { secondsToTimestamp } from '../../lib/time';

describe('secondsToTimestamp', () => {
  it('formats zero as 00:00:00', () => {
    expect(secondsToTimestamp(0)).toBe('00:00:00');
  });

  it('formats seconds under a minute', () => {
    expect(secondsToTimestamp(45)).toBe('00:00:45');
  });

  it('formats minutes and seconds', () => {
    expect(secondsToTimestamp(125)).toBe('00:02:05');
  });

  it('formats hours, minutes and seconds', () => {
    expect(secondsToTimestamp(3661)).toBe('01:01:01');
  });
});
