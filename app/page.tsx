'use client';

import { useState } from 'react';

interface FormatOption {
  id: string;
  label: string;
}

interface InfoResponse {
  title: string;
  durationSeconds: number;
  videoFormats: FormatOption[];
  audioFormats: FormatOption[];
}

interface JobStatusResponse {
  status: 'queued' | 'processing' | 'ready' | 'error' | 'expired';
  downloadUrl?: string;
  errorMessage?: string;
}

export default function Page() {
  const [url, setUrl] = useState('');
  const [wholeVideo, setWholeVideo] = useState(false);
  const [startSeconds, setStartSeconds] = useState(0);
  const [endSeconds, setEndSeconds] = useState(0);
  const [mediaType, setMediaType] = useState<'video' | 'audio'>('video');
  const [formatId, setFormatId] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [info, setInfo] = useState<InfoResponse | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function lookupInfo() {
    setError(null);
    const response = await fetch('/api/info', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    setInfo(body);
  }

  async function submitJob() {
    setError(null);
    if (!acceptedTerms) {
      setError('Confirme que tem direito sobre o conteúdo antes de continuar.');
      return;
    }
    const response = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, wholeVideo, startSeconds, endSeconds, mediaType, formatId }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error);
      return;
    }
    pollJobStatus(body.jobId);
  }

  function pollJobStatus(jobId: string) {
    const interval = setInterval(async () => {
      const response = await fetch(`/api/jobs/${jobId}`);
      const body: JobStatusResponse = await response.json();
      setJobStatus(body);
      if (body.status === 'ready' || body.status === 'error' || body.status === 'expired') {
        clearInterval(interval);
      }
    }, 2000);
  }

  const formats = mediaType === 'video' ? info?.videoFormats ?? [] : info?.audioFormats ?? [];

  return (
    <main>
      <div data-testid="ad-slot">Anúncio</div>

      <label htmlFor="url">Link</label>
      <input id="url" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={lookupInfo} />

      <label htmlFor="wholeVideo">Vídeo inteiro</label>
      <input
        id="wholeVideo"
        type="checkbox"
        checked={wholeVideo}
        onChange={(e) => setWholeVideo(e.target.checked)}
      />

      <label htmlFor="startSeconds">Tempo de início</label>
      <input
        id="startSeconds"
        type="number"
        disabled={wholeVideo}
        value={startSeconds}
        onChange={(e) => setStartSeconds(Number(e.target.value))}
      />

      <label htmlFor="endSeconds">Tempo de fim</label>
      <input
        id="endSeconds"
        type="number"
        disabled={wholeVideo}
        value={endSeconds}
        onChange={(e) => setEndSeconds(Number(e.target.value))}
      />

      <label>
        <input
          type="radio"
          name="mediaType"
          value="video"
          checked={mediaType === 'video'}
          onChange={() => {
            setMediaType('video');
            setFormatId('');
          }}
        />
        Vídeo
      </label>
      <label>
        <input
          type="radio"
          name="mediaType"
          value="audio"
          checked={mediaType === 'audio'}
          onChange={() => {
            setMediaType('audio');
            setFormatId('');
          }}
        />
        Áudio
      </label>

      <select value={formatId} onChange={(e) => setFormatId(e.target.value)}>
        <option value="">Selecione um formato</option>
        {formats.map((format) => (
          <option key={format.id} value={format.id}>
            {format.label}
          </option>
        ))}
      </select>

      <label htmlFor="acceptedTerms">
        <input
          id="acceptedTerms"
          type="checkbox"
          checked={acceptedTerms}
          onChange={(e) => setAcceptedTerms(e.target.checked)}
        />
        Confirmo que tenho direito de baixar este conteúdo
      </label>

      <button onClick={submitJob}>Baixar</button>

      {error && <p role="alert">{error}</p>}
      {jobStatus?.status === 'ready' && jobStatus.downloadUrl && (
        <a href={jobStatus.downloadUrl}>Baixar arquivo</a>
      )}
      {jobStatus?.status === 'error' && <p role="alert">{jobStatus.errorMessage}</p>}
      {jobStatus?.status === 'expired' && <p role="alert">Link expirado, gere novamente.</p>}

      <footer>
        <a href="mailto:contato@exemplo.com?subject=Denúncia%20de%20conteúdo">
          Denunciar conteúdo / solicitar remoção
        </a>
      </footer>
    </main>
  );
}
