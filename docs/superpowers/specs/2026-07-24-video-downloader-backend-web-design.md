# Design: Serviço de Download de Vídeos (Backend + Site) — MVP

Data: 2026-07-24
Status: Aprovado para plano de implementação

## Contexto

Primeiro de vários subprojetos de um serviço público de download de vídeos de
qualquer site suportado, baseado em [yt-dlp](https://github.com/yt-dlp/yt-dlp).
Este documento cobre apenas o **backend + site (web)**. Apps desktop e mobile
serão subprojetos separados, com seus próprios specs, construídos para
consumir a mesma API depois que este MVP estiver validado.

## Escopo

**Incluído neste subprojeto:**
- Site em Next.js (Vercel) com formulário de submissão.
- Backend/API que processa os pedidos via yt-dlp + ffmpeg.
- Monetização via anúncios.
- Uso público, anônimo, sem contas de usuário.
- Teto prático de 2 horas de duração por vídeo.

**Explicitamente fora de escopo (por decisão do usuário):**
- Contas de usuário / login.
- Planos pagos / cobrança.
- Apps desktop e mobile (subprojetos futuros).
- Restrição de sites de origem além do que o yt-dlp já suporta.

## Funcionalidades do formulário

- Campo de link (qualquer site suportado pelo yt-dlp).
- Tempo de início e tempo de fim, OU checkbox "vídeo inteiro".
- Escolha entre vídeo ou apenas áudio.
- Seleção de formato/qualidade a partir de uma **lista curada** (não expõe
  todos os formatos brutos do yt-dlp):
  - Vídeo: MP4 (melhor qualidade, 1080p, 720p, 480p).
  - Áudio: MP3, M4A.

## Arquitetura

```
[Navegador]
    │ (1) submete link + opções (início/fim, vídeo|áudio, formato)
    ▼
[Next.js App Router — Vercel]
    │ (2) valida entrada, cria job
    ▼
[Vercel Queue] ──(3) enfileira job──▶ [Vercel Sandbox]
                                          │ (4) roda yt-dlp
                                          │     - extrai formatos disponíveis
                                          │     - baixa/corta trecho (--download-sections)
                                          │     - converte p/ formato pedido (ffmpeg)
                                          ▼
                                    [Vercel Blob — privado]
                                          │ (5) upload do arquivo processado
                                          ▼
[Navegador] ◀──(6) polling de status──── [Next.js API]
    │ (7) quando pronto, recebe URL assinada (expira em ~1h)
    ▼
  download direto do Blob
```

### Componentes

1. **Frontend (Next.js/React)** — formulário de submissão, tela de
   progresso/status do job, botão de download quando pronto, espaços de
   anúncios (ex: acima do formulário, ao lado do resultado).
2. **API de consulta de metadados** (`/api/info`) — chama yt-dlp
   (`--dump-json`) via Sandbox para obter duração real, título e formatos
   disponíveis. Usada para popular a lista curada de formatos e validar o
   teto de 2h **antes** de qualquer processamento pesado.
3. **API de submissão de job** (`/api/jobs`) — valida link, tempos de
   início/fim, formato escolhido; cria registro do job; publica na Vercel
   Queue; retorna `jobId`.
4. **Worker (Vercel Sandbox)** — consome jobs da Queue, executa yt-dlp +
   ffmpeg isolado na microVM, sobe resultado para o Blob, atualiza status do
   job.
5. **Armazenamento (Vercel Blob, privado)** — guarda arquivo processado por
   tempo limitado (~1h) com URL assinada; cron de limpeza remove arquivos
   expirados.
6. **Persistência de status de job** — tabela leve (`jobId → status/erro/url`)
   via banco do Vercel Marketplace (ex: Neon Postgres). Não armazena dados de
   usuário, só o registro do job.
7. **Anúncios** — integração de provedor de ads (ex: Google AdSense) no
   frontend, sem relação com o backend de processamento.

## Tratamento de Erros

| Cenário | Tratamento |
|---|---|
| Link inválido ou site não suportado | Erro na consulta de metadados, antes de processar |
| Vídeo excede teto de 2h | Bloqueado na consulta de metadados, mensagem explicando o limite |
| Início/fim inválido (início > fim, fora da duração) | Validado no frontend e revalidado na API |
| Vídeo removido/privado/geo-bloqueado no momento do processamento | yt-dlp falha no Sandbox → job "erro", mensagem genérica |
| Sandbox trava ou estoura tempo de execução | Timeout tratado no worker → job "erro", usuário pode tentar novamente |
| Muitas requisições do mesmo IP | Rate limiting na API de submissão |
| Link de download expirado | Mensagem "expirado, gere novamente" em vez de link quebrado |
| Falha ao subir resultado no Blob | Job "erro", arquivo temporário do Sandbox descartado |

Todo erro é refletido no status do job consultado via polling — nunca falha silenciosa.

## Considerações Legais / Abuso

- **Termos de Uso**: checkbox obrigatório antes de submeter — "Confirmo que
  tenho direito de baixar este conteúdo."
- **Sem hospedagem permanente**: arquivos expiram e são apagados
  automaticamente; o serviço não vira repositório de conteúdo.
- **Sem indexação/descoberta pública**: o site não lista nem sugere vídeos de
  terceiros, só processa o link fornecido pelo próprio usuário.
- **Canal de remoção/denúncia**: contato para pedidos de remoção/reclamação de
  direitos autorais.
- **Rate limiting por IP** ajuda a evitar uso do serviço para downloads em
  massa/automatizados.

Estas medidas reduzem exposição legal e demonstram boa-fé, mas não eliminam o
risco de plataformas de origem (ex: YouTube) considerarem isso violação de
seus Termos de Serviço.

## Estratégia de Testes

- **Unitários**: validação de entrada (link, início < fim, dentro da
  duração, formato pertence à lista curada).
- **Integração (API)**: fluxo completo `/api/info` → `/api/jobs` → polling de
  status, usando um vídeo curto e estável como fixture.
- **Worker (Sandbox)**: teste isolado do wrapper yt-dlp/ffmpeg — corte de
  trecho, extração de áudio, conversão de formato — validando duração/formato
  de saída.
- **Erros end-to-end**: link inválido, vídeo acima do teto, site não
  suportado, link expirado — cada um deve produzir a mensagem correta.
- **Rate limiting**: simula N+1 requisições do mesmo IP, confirma bloqueio.
- Sem testes de carga/performance nesta fase inicial.

## Decisões em aberto para o plano de implementação

- Duração exata de expiração do link de download no Blob (sugestão: 1h).
- Limite exato de rate limiting por IP (nº de jobs / janela de tempo).
- Provedor de banco de dados leve para status de job (Neon via Marketplace é
  a opção natural dado o ambiente Vercel).
