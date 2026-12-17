import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Por glob, e não por import: a função roda no Deno, e a checagem de tipos do site não a entende.
const { sincronizarAnuncios } = Object.values(
  import.meta.glob('../../supabase/functions/_shared/anuncios.ts', { eager: true }),
)[0] as { sincronizarAnuncios: (...args: unknown[]) => Promise<{ ok: boolean }> };

// A sincronização com o Vigia e o banco de mentira: só o que a leitura das
// origens usa. O Vigia falso obedece ao filtro de status da consulta.
const LEADS = [
  { id: 'conversou', workspace_id: 'w1', provider: 'google', phone: '5511900000001', status: 'contacted', campaign_id: '77', campaign_name: null, adset_id: null, adset_name: null, ad_id: null, ad_name: 'quiropraxia', created_at: '2026-12-16T01:00:00Z' },
  { id: 'so-clicou', workspace_id: 'w1', provider: 'google', phone: '5511900000000', status: 'clicked', campaign_id: '77', campaign_name: null, adset_id: null, adset_name: null, ad_id: null, ad_name: 'quiropraxia', created_at: '2026-12-16T02:00:00Z' },
  { id: 'ja-tinha-nome', workspace_id: 'w1', provider: 'google', phone: '5511900000003', status: 'converted', campaign_id: '77', campaign_name: 'Nome do Vigia', adset_id: null, adset_name: null, ad_id: null, ad_name: null, created_at: '2026-12-16T02:30:00Z' },
  { id: 'sem-gasto', workspace_id: 'w1', provider: 'google', phone: '5511900000004', status: 'contacted', campaign_id: '99', campaign_name: null, adset_id: null, adset_name: null, ad_id: null, ad_name: null, created_at: '2026-12-16T02:40:00Z' },
  { id: 'sem-status', workspace_id: 'w1', provider: 'meta', phone: '5511900000002', status: null, campaign_id: null, campaign_name: null, adset_id: null, adset_name: null, ad_id: 'a1', ad_name: null, created_at: '2026-12-16T03:00:00Z' },
];
const GASTO = [
  { tenant_id: 'outra', campanha_id: '77', campanha: 'Campanha de outra empresa', anuncio_id: null, anuncio: null, conjunto: null, dia: '2026-12-16' },
  { tenant_id: 't1', campanha_id: '77', campanha: 'Nome antigo', anuncio_id: null, anuncio: null, conjunto: null, dia: '2026-12-01' },
  { tenant_id: 't1', campanha_id: '77', campanha: 'CA - LAPA07', anuncio_id: null, anuncio: null, conjunto: null, dia: '2026-12-15' },
  { tenant_id: 't1', campanha_id: '88', campanha: 'Campanha Meta', anuncio_id: 'a1', anuncio: 'Vídeo 1', conjunto: 'Conjunto 1', dia: '2026-12-15' },
];

function bancoFalso(gravadas: any[], erro: { message: string } | null = null, tabelaComErro = 'anuncio_gasto') {
  return {
    from(tabela: string) {
      let linhas: any[] = tabela === 'anuncio_gasto' ? [...GASTO] : tabela === 'wa_accounts' ? [{ tenant_id: 't1', instancia: 'Lapa', unidade: 'Lapa' }] : [];
      const q: any = {
        select: () => q,
        eq: (c: string, v: unknown) => { linhas = linhas.filter((l) => l[c] === v); return q; },
        in: (c: string, v: unknown[]) => { linhas = linhas.filter((l) => v.includes(l[c])); return q; },
        not: (c: string) => { linhas = linhas.filter((l) => l[c] !== null); return q; },
        order: (c: string, o?: { ascending: boolean }) => { linhas.sort((a, b) => (a[c] < b[c] ? -1 : 1) * (o?.ascending === false ? -1 : 1)); return q; },
        limit: (n: number) => { linhas = linhas.slice(0, n); return q; },
        upsert: async (l: any[]) => { gravadas.push(...l); return { error: null }; },
        then: (ok: any) => ok(erro && tabela === tabelaComErro
          ? { data: null, count: null, error: erro }
          : { data: linhas, count: linhas.length, error: null }),
      };
      return q;
    },
  } as any;
}

describe('origem dos contatos que vieram de anúncio', () => {
  let leads: any[];
  let entreAsPaginas: () => void;
  beforeEach(() => {
    leads = LEADS;
    entreAsPaginas = () => {};
    vi.stubGlobal('Deno', { env: { get: () => 'x' } });
    vi.stubGlobal('fetch', async (url: string) => {
      const u = new URL(url);
      const de = Number(u.searchParams.get('offset') ?? 0);
      if (de) entreAsPaginas();
      const semClique = u.searchParams.get('or') === '(status.is.null,status.neq.clicked)';
      const dados = u.pathname.endsWith('/workspaces') ? [{ id: 'w1', whatsapp_instance_name: 'Lapa' }]
        : leads.filter((l) => !semClique || l.status !== 'clicked');
      // Como o Supabase: no máximo 1.000 linhas por pedido, qualquer que seja o limit.
      const limite = Math.min(Number(u.searchParams.get('limit') ?? 1000), 1000);
      // Sem ordem que desempate, o Postgres pode devolver cada página numa ordem.
      const estavel = /(^|,)id$/.test(u.searchParams.get('order') ?? '');
      const naOrdem = de && !estavel ? [...dados].reverse() : dados;
      return { ok: true, json: async () => structuredClone(naOrdem.slice(de, de + limite)) };
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const sincroniza = async () => {
    const gravadas: any[] = [];
    const r = await sincronizarAnuncios(bancoFalso(gravadas), 't1', ['w1'], { soOrigens: true });
    expect(r.ok).toBe(true);
    return new Map(gravadas.map((g) => [g.vigia_id, g]));
  };

  it('quem clicou e não mandou mensagem não vira contato', async () => {
    const g = await sincroniza();
    expect([...g.keys()].sort()).toEqual(['conversou', 'ja-tinha-nome', 'sem-gasto', 'sem-status']);
  });

  it('o contato do Google ganha o nome mais recente da campanha, pelo código dela', async () => {
    const g = await sincroniza();
    expect(g.get('conversou')).toMatchObject({ campanha: 'CA - LAPA07', anuncio: 'quiropraxia', unidade: 'Lapa' });
  });

  it('não troca o nome que já veio do Vigia nem inventa nome para campanha sem gasto', async () => {
    const g = await sincroniza();
    expect(g.get('ja-tinha-nome').campanha).toBe('Nome do Vigia');
    expect(g.get('sem-gasto').campanha ?? null).toBeNull();
  });

  it('traz todos os contatos, mesmo acima das 1.000 linhas por pedido do Vigia', async () => {
    leads = Array.from({ length: 2300 }, (_, i) => ({ ...LEADS[0], id: `c${i}` }));
    const g = await sincroniza();
    expect(g.size).toBe(2300);
    expect(g.has('c2299')).toBe(true);
  });

  it('contato que entra no meio da leitura não repete nem tira os outros', async () => {
    leads = Array.from({ length: 2300 }, (_, i) => ({ ...LEADS[0], id: `c${i}` }));
    entreAsPaginas = () => { leads = [{ ...LEADS[0], id: `novo${leads.length}` }, ...leads]; };
    const gravadas: any[] = [];
    await sincronizarAnuncios(bancoFalso(gravadas), 't1', ['w1'], { soOrigens: true });
    const ids = gravadas.map((g) => g.vigia_id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id.startsWith('c'))).toHaveLength(2300);
  });

  it('se a busca dos nomes da Meta falhar, avisa e não grava vazio por cima', async () => {
    leads = LEADS.filter((l) => l.provider === 'meta');
    const gravadas: any[] = [];
    const r = await sincronizarAnuncios(bancoFalso(gravadas, { message: 'banco fora' }), 't1', ['w1'], { soOrigens: true });
    expect(r.ok).toBe(false);
    expect(gravadas).toEqual([]);
  });

  it('se a leitura dos números falhar, para antes de gravar contato sem unidade', async () => {
    const gravadas: any[] = [];
    await expect(sincronizarAnuncios(bancoFalso(gravadas, { message: 'banco fora' }, 'wa_accounts'), 't1', ['w1'], { soOrigens: true }))
      .rejects.toThrow('banco fora');
    expect(gravadas).toEqual([]);
  });

  it('se a busca do nome do Google falhar, avisa e não grava vazio por cima', async () => {
    leads = LEADS.filter((l) => l.provider === 'google');
    const gravadas: any[] = [];
    const r = await sincronizarAnuncios(bancoFalso(gravadas, { message: 'banco fora' }), 't1', ['w1'], { soOrigens: true });
    expect(r.ok).toBe(false);
    expect(gravadas).toEqual([]);
  });

  it('o da Meta continua ganhando os nomes pelo código do anúncio', async () => {
    const g = await sincroniza();
    expect(g.get('sem-status')).toMatchObject({ campanha: 'Campanha Meta', conjunto: 'Conjunto 1', anuncio: 'Vídeo 1' });
  });
});
