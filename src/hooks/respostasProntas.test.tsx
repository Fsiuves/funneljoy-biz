// Arquivo das respostas prontas (04/12/2026): a resposta "audiopronto" ficou salva apontando
// para um arquivo que o próprio CRM apagou, e a conversa só dizia "Não foi possível abrir".
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => ({
  download: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  gravar: vi.fn(), // update ou insert em quick_replies
  conferir: vi.fn(), // select da resposta que aponta para o arquivo novo
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    schema: () => ({}),
    storage: { from: () => ({ download: sb.download, upload: sb.upload, remove: sb.remove }) },
    from: () => ({
      update: () => ({ eq: () => sb.gravar() }),
      insert: () => sb.gravar(),
      select: () => ({ eq: () => ({ maybeSingle: () => sb.conferir() }) }),
    }),
  },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import { ArquivoDaRespostaFaltando, baixarAnexoResposta, mensagemDeErro, useSalvarRespostaPronta } from './useAtendimento';

const naoExiste = () => new Response(
  JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }), { status: 400 });

describe('baixarAnexoResposta', () => {
  beforeEach(() => vi.clearAllMocks());

  it('devolve o arquivo quando existe', async () => {
    const blob = new Blob(['oi']);
    sb.download.mockResolvedValue({ data: blob, error: null });
    await expect(baixarAnexoResposta('e/a.ogg')).resolves.toBe(blob);
  });

  it('arquivo apagado do armazenamento vira o aviso de anexar de novo', async () => {
    sb.download.mockResolvedValue({ data: null, error: { message: '{}', originalError: naoExiste() } });
    const erro = await baixarAnexoResposta('e/a.ogg').catch((e) => e);
    expect(erro).toBeInstanceOf(ArquivoDaRespostaFaltando);
    expect(mensagemDeErro(erro)).toMatch(/não existe mais.*Configurações > Respostas prontas/);
  });

  it('rede caída segue como erro de conexão', async () => {
    const rede = Object.assign(new Error('Failed to fetch'), { originalError: new TypeError('Failed to fetch') });
    sb.download.mockResolvedValue({ data: null, error: rede });
    const erro = await baixarAnexoResposta('e/a.ogg').catch((e) => e);
    expect(mensagemDeErro(erro)).toBe('Sem conexão com o servidor. Tente de novo em instantes.');
  });

  it('outro erro do servidor fica com a mensagem de antes', async () => {
    sb.download.mockResolvedValue({ data: null, error: { message: '{}', originalError: new Response('x', { status: 500 }) } });
    await expect(baixarAnexoResposta('e/a.ogg')).rejects.toThrow('Não foi possível abrir o arquivo da resposta pronta.');
  });
});

describe('useSalvarRespostaPronta com arquivo novo', () => {
  const embrulho = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
  const salvar = async () => {
    const { result } = renderHook(() => useSalvarRespostaPronta(), { wrapper: embrulho });
    let erro: unknown = null;
    await act(async () => {
      await result.current.mutateAsync({
        id: 'r1', unidade: null, atalho: 'audiopronto', texto: '', tenantId: 'e',
        anexo: { arquivo: new Blob(['a']), nome: 'audio.ogg', mimetype: 'audio/ogg' },
        anexoAnterior: 'e/antigo.ogg',
      }).catch((e) => { erro = e; });
    });
    const novo = sb.upload.mock.calls[0][0] as string;
    const apagados = sb.remove.mock.calls.map((c) => c[0][0]);
    return { erro, novo, apagados };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    sb.upload.mockResolvedValue({ error: null });
    sb.remove.mockResolvedValue({ error: null });
  });

  it('salvou normalmente: apaga só o arquivo de antes', async () => {
    sb.gravar.mockResolvedValue({ error: null });
    const { erro, apagados } = await salvar();
    expect(erro).toBeNull();
    expect(apagados).toEqual(['e/antigo.ogg']);
  });

  it('erro depois de o banco gravar (prazo esgotado): não apaga o arquivo novo e conta como salvo', async () => {
    sb.gravar.mockResolvedValue({ error: { message: 'Tempo esgotado' } });
    sb.conferir.mockResolvedValue({ data: { id: 'r1' }, error: null });
    const { erro, novo, apagados } = await salvar();
    expect(erro).toBeNull();
    expect(apagados).not.toContain(novo);
    expect(apagados).toEqual(['e/antigo.ogg']);
  });

  it('não gravou de verdade: apaga o arquivo novo e mostra o erro', async () => {
    sb.gravar.mockResolvedValue({ error: { message: 'falhou' } });
    sb.conferir.mockResolvedValue({ data: null, error: null });
    const { erro, novo, apagados } = await salvar();
    expect((erro as Error).message).toBe('falhou');
    expect(apagados).toEqual([novo]);
  });

  it('sem conseguir conferir: não apaga nada e mostra o erro', async () => {
    sb.gravar.mockResolvedValue({ error: { message: 'Tempo esgotado' } });
    sb.conferir.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
    const { erro, apagados } = await salvar();
    expect((erro as Error).message).toBe('Tempo esgotado');
    expect(apagados).toEqual([]);
  });
});
