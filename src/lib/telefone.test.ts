import { describe, expect, it } from 'vitest';
import { chaveTelefone, filtroDaBusca, likeMesmoTelefone, telefoneCombina } from './telefone';

// O like do Postgres, para conferir os filtros contra números de conversa.
const passa = (like: string | null, phone: string) => !!like && new RegExp(`^${like.replace(/%/g, '.*')}$`).test(phone);

const passaBusca = (digitados: string, phone: string) =>
  filtroDaBusca(digitados).split(',').some((f) => passa(f.replace('phone.like.', ''), phone));

const COM_9 = '5511987654321';
const SEM_9 = '551187654321';
const OUTRO_DDD = '5521987654321';

describe('mesmo telefone (abrir a conversa do paciente)', () => {
  it('com ou sem o 55, o nono dígito e a pontuação', () => {
    for (const t of ['5511987654321', '11987654321', '+55 (11) 98765-4321', '1187654321', '551187654321']) {
      expect(passa(likeMesmoTelefone(t), COM_9), t).toBe(true);
      expect(passa(likeMesmoTelefone(t), SEM_9), t).toBe(true);
    }
  });
  it('outro DDD com o mesmo final é outra pessoa', () => {
    expect(passa(likeMesmoTelefone(OUTRO_DDD), COM_9)).toBe(false);
    expect(passa(likeMesmoTelefone('11987654321'), OUTRO_DDD)).toBe(false);
  });
  it('número de fora do Brasil, só inteiro; sem DDD, pelo fim; curto demais, nenhum', () => {
    expect(likeMesmoTelefone('351912345678')).toBe('351912345678');
    expect(likeMesmoTelefone('98765-4321')).toBe('%87654321');
    expect(likeMesmoTelefone('4321')).toBeNull();
    expect(likeMesmoTelefone(null)).toBeNull();
  });
});

describe('número digitado na busca', () => {
  it('acha a conversa em todo o caminho da digitação', () => {
    for (const digitado of ['11987654321', '5511987654321', '987654321', '011987654321']) {
      for (let n = digitado.startsWith('0') ? 12 : 4; n <= digitado.length; n++) {
        const parte = digitado.slice(0, n);
        expect(telefoneCombina(COM_9, parte), parte).toBe(true);
        expect(passaBusca(parte, COM_9), parte).toBe(true);
      }
    }
  });
  it('número completo acha também a conversa sem o nono dígito, e o contrário', () => {
    for (const d of ['11987654321', '5511987654321', '1187654321', '551187654321']) {
      for (const phone of [COM_9, SEM_9]) {
        expect(telefoneCombina(phone, d), `${d} ${phone}`).toBe(true);
        expect(passaBusca(d, phone), `${d} ${phone}`).toBe(true);
      }
    }
  });
  it('com DDD, não traz o de outro DDD; sem DDD, traz os dois', () => {
    for (const d of ['21987654321', '5521987654321', '2187654321']) {
      expect(telefoneCombina(COM_9, d), d).toBe(false);
      expect(passaBusca(d, COM_9), d).toBe(false);
    }
    expect(telefoneCombina(COM_9, '987654321') && telefoneCombina(OUTRO_DDD, '987654321')).toBe(true);
  });
  it('final do número começando em zero conta o zero', () => {
    expect(telefoneCombina('5511987650011', '0011')).toBe(true);
    expect(telefoneCombina(COM_9, '0011')).toBe(false);
    expect(passaBusca('00000011', COM_9)).toBe(false);
  });
  it('DDD terminado em 9 e DDD 99', () => {
    expect(telefoneCombina('5599987654321', '99987654321')).toBe(true);
    expect(telefoneCombina('559987654321', '99987654321')).toBe(true);
    expect(telefoneCombina('5519987654321', '19987654321')).toBe(true);
    expect(telefoneCombina('5511987654321', '19987654321')).toBe(false);
    expect(passaBusca('19987654321', '5511987654321')).toBe(false);
  });
});

it('o DDD digitado só traz conversa desse DDD, em todos os DDDs', () => {
  const ddds = Array.from({ length: 89 }, (_, i) => String(i + 11));
  for (const a of ddds) for (const b of ddds) {
    for (const digitado of [`${a}987654321`, `55${a}987654321`]) {
      for (const phone of [`55${b}987654321`, `55${b}87654321`]) {
        if (telefoneCombina(phone, digitado) !== (a === b) || passaBusca(digitado, phone) !== (a === b)) {
          throw new Error(`${digitado} contra ${phone}`);
        }
      }
    }
    if (passa(likeMesmoTelefone(`${a}987654321`), `55${b}987654321`) !== (a === b)) throw new Error(`mesmo: ${a} ${b}`);
  }
});

it('a chave segue crm.phone_key', () => {
  expect(chaveTelefone('+55 11 98765-4321')).toBe('551187654321');
  expect(chaveTelefone('11987654321')).toBe('551187654321');
});
