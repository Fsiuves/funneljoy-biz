// Arquivo das respostas prontas (04/12/2026): a resposta "audiopronto" ficou apontando para um
// arquivo que o próprio CRM apagou, e a conversa só dizia "Não foi possível abrir".
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => ({
  download: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  gravar: vi.fn(), // update ou insert em quick_replies, com .select('id')
  apagar: vi.fn(), // delete em quick_replies, com .select('id')
  conferir: vi.fn(), // select da resposta que aponta para o arquivo novo
  conferidoPor: [] as unknown[][],
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    schema: () => ({}),
    storage: { from: () => ({ download: sb.download, upload: sb.upload, remove: sb.remove }) },
    from: () => ({
      update: () => ({ eq: () => ({ select: () => sb.gravar() }) }),
      insert: () => ({ select: () => sb.gravar() }),
      delete: () => ({ eq: () => ({ select: () => sb.apagar() }) }),
      select: () => ({
        eq: (...args: unknown[]) => {
          sb.conferidoPor.push(args);
          return { maybeSingle: () => sb.conferir() };
        },
      }),
    }),
  },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import {
  ArquivoDaRespostaFaltando, baixarAnexoResposta, mensagemDeErro, useApagarRespostaPronta, useSalvarRespostaPronta,
  type RespostaPronta,
} from './useAtendimento';

const naoExiste = () => new Response(
  JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }), { status: 400 });

const embrulho = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  sb.conferidoPor.length = 0;
  sb.upload.mockResolvedValue({ error: null });
  sb.remove.mockResolvedValue({ error: null });
});

describe('baixarAnexoResposta', () => {
  it('devolve o arquivo quando existe', async () => {
    const blob = new Blob(['oi']);
    sb.download.mockResolvedValue({ data: blob, error: null });
    await expect(baixarAnexoResposta('e/a.ogg')).resolves.toBe(blob);
  });

  it('arquivo apagado do armazenamento vira o aviso de anexar de novo', async () => {
    sb.download.mockResolvedValue({ data: null, error: { message: '{}', originalError: naoExiste() } });
    const erro = await baixarAnexoResposta('e/a.ogg').catch((e) => e);
    expect(erro).toBeInstanceOf(ArquivoDaRespostaFaltando);
    expect(mensagemDeErro(erro)).toMatch(/não está mais disponível.*gerente ou a direção/);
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

  it('salvou normalmente: apaga só o arquivo de antes', async () => {
    sb.gravar.mockResolvedValue({ data: [{ id: 'r1' }], error: null });
    const { erro, apagados } = await salvar();
    expect(erro).toBeNull();
    expect(apagados).toEqual(['e/antigo.ogg']);
  });

  it('a regra do banco não deixou mexer (nenhuma linha alterada): mantém o arquivo de antes', async () => {
    sb.gravar.mockResolvedValue({ data: [], error: null });
    const { erro, novo, apagados } = await salvar();
    expect((erro as Error).message).toMatch(/não pode mexer nesta resposta/);
    expect(apagados).toEqual([novo]);
    expect(apagados).not.toContain('e/antigo.ogg');
  });

  it('erro do banco (atalho repetido): apaga o arquivo novo sem conferir', async () => {
    sb.gravar.mockResolvedValue({ data: null, error: { message: 'duplicate', code: '23505' } });
    const { erro, novo, apagados } = await salvar();
    expect((erro as Error).message).toBe('Já existe uma resposta com esse atalho nessa unidade.');
    expect(apagados).toEqual([novo]);
    expect(sb.conferir).not.toHaveBeenCalled();
  });

  // O supabase-js monta a mensagem do prazo esgotado como "TimeoutError: Tempo esgotado", com code ''.
  const prazo = { message: 'TimeoutError: Tempo esgotado', code: '' };
  const semConexao = 'Sem conexão com o servidor. Tente de novo em instantes.';

  it('prazo esgotado e o banco já gravou: conta como salvo e não apaga o arquivo novo', async () => {
    sb.gravar.mockResolvedValue({ data: null, error: prazo });
    sb.conferir.mockResolvedValue({ data: { id: 'r1' }, error: null });
    const { erro, novo, apagados } = await salvar();
    expect(erro).toBeNull();
    expect(sb.conferidoPor).toEqual([['anexo_caminho', novo]]);
    expect(apagados).toEqual(['e/antigo.ogg']);
  });

  it('prazo esgotado e o banco ainda não gravou: não apaga nada (pode gravar depois)', async () => {
    sb.gravar.mockResolvedValue({ data: null, error: prazo });
    sb.conferir.mockResolvedValue({ data: null, error: null });
    const { erro, apagados } = await salvar();
    expect(mensagemDeErro(erro)).toBe(semConexao);
    expect(apagados).toEqual([]);
  });

  it('prazo esgotado sem conseguir conferir: não apaga nada', async () => {
    sb.gravar.mockResolvedValue({ data: null, error: prazo });
    sb.conferir.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } });
    const { erro, apagados } = await salvar();
    expect(mensagemDeErro(erro)).toBe(semConexao);
    expect(apagados).toEqual([]);
  });
});

describe('useApagarRespostaPronta', () => {
  const resposta = { id: 'r1', anexo_caminho: 'e/audio.ogg' } as RespostaPronta;
  const apagar = async () => {
    const { result } = renderHook(() => useApagarRespostaPronta(), { wrapper: embrulho });
    let erro: unknown = null;
    await act(async () => { await result.current.mutateAsync(resposta).catch((e) => { erro = e; }); });
    return { erro, apagados: sb.remove.mock.calls.map((c) => c[0][0]) };
  };

  it('apagou a resposta: apaga o arquivo dela', async () => {
    sb.apagar.mockResolvedValue({ data: [{ id: 'r1' }], error: null });
    const { erro, apagados } = await apagar();
    expect(erro).toBeNull();
    expect(apagados).toEqual(['e/audio.ogg']);
  });

  it('a regra do banco não deixou apagar: o arquivo fica', async () => {
    sb.apagar.mockResolvedValue({ data: [], error: null });
    const { erro, apagados } = await apagar();
    expect((erro as Error).message).toMatch(/não pode apagar esta resposta/);
    expect(apagados).toEqual([]);
  });
});
