// tests/app/page.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Page from '../../app/page';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        title: 'Video',
        durationSeconds: 120,
        videoFormats: [{ id: 'video-720p', label: '720p (MP4)' }],
        audioFormats: [{ id: 'audio-mp3', label: 'MP3' }],
      }),
    }),
  );
});

describe('Page', () => {
  it('renders the link field, time fields, media type choice, ad slot, terms checkbox, and report contact', () => {
    render(<Page />);
    expect(screen.getByLabelText(/link/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/tempo de início/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/tempo de fim/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/vídeo inteiro/i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /vídeo/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /áudio/i })).toBeInTheDocument();
    expect(screen.getByTestId('ad-slot')).toBeInTheDocument();
    expect(screen.getByLabelText(/confirmo que tenho direito/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /denunciar|remoção/i })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:'),
    );
  });

  it('disables the time range fields when "vídeo inteiro" is checked', async () => {
    const user = userEvent.setup();
    render(<Page />);
    const wholeVideoCheckbox = screen.getByLabelText(/vídeo inteiro/i);
    await user.click(wholeVideoCheckbox);
    expect(screen.getByLabelText(/tempo de início/i)).toBeDisabled();
    expect(screen.getByLabelText(/tempo de fim/i)).toBeDisabled();
  });

  it('blocks submission with an error when the terms checkbox is not checked', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: /baixar/i }));
    expect(
      screen.getByText(/confirme que tem direito sobre o conteúdo/i),
    ).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith(
      '/api/jobs',
      expect.anything(),
    );
  });

  it('resets the selected format when switching from vídeo to áudio', async () => {
    const user = userEvent.setup();
    render(<Page />);

    await user.type(screen.getByLabelText(/link/i), 'https://youtube.com/watch?v=abc');
    await user.tab();

    const select = await screen.findByRole('combobox');
    await user.selectOptions(select, 'video-720p');
    expect(select).toHaveValue('video-720p');

    await user.click(screen.getByRole('radio', { name: /áudio/i }));

    expect(select).toHaveValue('');
  });
});
