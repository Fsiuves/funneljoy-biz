/** "5511987654321" e "551187654321" viram a mesma chave: 55, DDD e os 8 finais. Igual a crm.phone_key. */
export function chaveTelefone(telefone: string): string {
  let d = (telefone ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return d.length >= 12 && d.startsWith('55') ? '55' + d.slice(2, 4) + d.slice(-8) : d;
}

/**
 * Filtro (like) das conversas do mesmo telefone, com ou sem o nono dígito. O DDD conta:
 * só pelos 8 finais, um paciente do DDD 21 abria a conversa de outra pessoa do 11
 * (revisão do PR 16, 16/12/2026). Número salvo sem DDD segue pelo fim.
 */
export function likeMesmoTelefone(telefone: string | null | undefined): string | null {
  const chave = chaveTelefone(telefone ?? '');
  if (chave.length < 8) return null;
  if (chave.length < 10) return `%${chave.slice(-8)}`;
  return /^55\d{10}$/.test(chave) ? `${chave.slice(0, 4)}%${chave.slice(4)}` : chave;
}

/**
 * Número digitado na busca, completo ou não: o começo (DDD, com ou sem 55) e os 8 finais.
 * Até 9 dígitos não dá para saber o DDD: só o fim. O nono dígito sai, para achar também
 * a conversa guardada sem ele.
 */
function partes(digitados: string): [string, string] {
  // O zero antes do DDD sai (011...); em quem busca só o final do número, ele conta.
  const d = digitados.length > 10 ? digitados.replace(/^0+/, '') : digitados;
  const fim = d.slice(-8);
  if (d.length < 10) return ['', fim];
  // Celular do DDD 55 (RS) sem o 55 do Brasil: sem isto, casaria com qualquer DDD.
  if (/^559\d{8}$/.test(d)) return ['5555', fim];
  const inicio = d.slice(0, -8);
  return [(d.length === 11 || d.length === 13) && inicio.endsWith('9') ? inicio.slice(0, -1) : inicio, fim];
}

/** Filtro or() do número digitado. O começo casa só no início: no meio, o DDD 19 achava "55119...". */
export function filtroDaBusca(digitados: string): string {
  const [inicio, fim] = partes(digitados);
  const likes = inicio ? [`55${inicio}%${fim}%`, `${inicio}%${fim}%`] : [`%${fim}%`];
  return likes.map((l) => `phone.like.${l}`).join(',');
}

/** O mesmo que filtroDaBusca, para as conversas que já estão na tela. */
export function telefoneCombina(phone: string, digitados: string): boolean {
  const [inicio, fim] = partes(digitados);
  const comecos = inicio ? [`55${inicio}`, inicio] : [''];
  return comecos.some((c) => phone.startsWith(c) && phone.indexOf(fim, c.length) >= 0);
}
