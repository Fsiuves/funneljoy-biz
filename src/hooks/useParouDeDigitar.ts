import { useEffect, useState } from 'react';

/** O termo só vai ao servidor quando a pessoa para de digitar. */
export function useParouDeDigitar(texto: string, ms = 250) {
  const [valor, setValor] = useState(texto);
  useEffect(() => {
    const t = setTimeout(() => setValor(texto), ms);
    return () => clearTimeout(t);
  }, [texto, ms]);
  return valor;
}
