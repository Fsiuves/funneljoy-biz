-- 58: busca por nome no Atendimento acha também o paciente do cadastro que não tem conversa (16/12/2026).
--
-- Por quê: no WhatsApp, a busca mostra as conversas e, embaixo, os contatos. No CRM, o nome de
-- um paciente cadastrado e sem conversa (cerca de 3.700 na clínica) dava "Nada nesta fila.".
--
-- crm.buscar_pacientes(termo, unidade): pacientes com esse nome, pela mesma regra de grafia de
-- crm.buscar_conversas, menos os que têm conversa que aquela busca acha (ligada ao cadastro, ou com
-- o mesmo telefone e o nome procurado). Em ordem alfabética, os 20 primeiros da unidade filtrada. Quem tem conversa com outro nome no WhatsApp entra: a tela
-- abre a conversa que existe. Só com telefone que dê para chamar (DDD e número). Roda com o login
-- de quem busca (RLS vale): atendente só acha os da unidade dela.
--
-- Só cria a função: rodar antes do merge. Sem ela, a tela nova segue como a de hoje.

create or replace function crm.buscar_pacientes(_termo text, _unidade text default null)
returns table (id uuid, name text, phone text, unidade text)
language sql
stable
as $$
  with t as (select crm.nome_busca(btrim(_termo)) as nome)
  select l.id, l.name, l.phone, l.unidade
    from crm.leads l, t
   where length(t.nome) >= 2
     and strpos(crm.nome_busca(l.name), t.nome) > 0
     and (_unidade is null or l.unidade is null or l.unidade = _unidade)
     and length(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g')) >= 10
     and not exists (select 1 from crm.conversations c where c.lead_id = l.id)
     and not exists (select 1 from crm.conversations c
                      where crm.phone_key(c.phone) = crm.phone_key(l.phone)
                        and strpos(crm.nome_busca(c.contact_name), t.nome) > 0)
   order by lower(l.name), l.id
   limit 20
$$;
revoke all on function crm.buscar_pacientes(text, text) from public, anon;
grant execute on function crm.buscar_pacientes(text, text) to authenticated;
