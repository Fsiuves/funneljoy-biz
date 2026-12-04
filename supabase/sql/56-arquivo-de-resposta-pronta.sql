-- 56: arquivo de resposta pronta só sai por quem pode alterar a resposta (04/12/2026, PR 12).
--
-- Por quê: a resposta "audiopronto" (das duas unidades) ficou apontando para um arquivo que
-- não existia mais. Caminho mais provável: uma atendente de Osasco (que vê a resposta das duas
-- unidades, mas não pode alterá-la) trocou ou tirou o áudio; o update passou sem erro e sem
-- mudar nada, e o CRM apagou o áudio antigo, porque a regra do bucket deixava qualquer
-- atendente apagar qualquer arquivo de resposta da empresa. O PR 12 corrige o CRM; esta
-- migração fecha o mesmo buraco no banco, para valer também para uma versão antiga do CRM
-- aberta em algum computador.
--
-- 1. crm.pode_apagar_arquivo_de_resposta(nome): falso quando o arquivo é de outra empresa ou
--    quando alguma resposta usa o arquivo e
--    a pessoa não pode alterar essa resposta (a mesma regra de "Respostas prontas: gerir":
--    com unidades isoladas, quem tem unidade só mexe nas respostas dela). Arquivo que nenhuma
--    resposta usa (o de antes de uma troca, o de uma resposta apagada, o novo de um salvamento
--    que falhou) sai como antes. Security definer: precisa enxergar respostas de outras
--    unidades, que o RLS esconde de quem tem unidade.
-- 2. "Respostas prontas: apagar arquivo" (storage.objects, delete): a regra de antes, mais a
--    função acima.
--
-- Desfazer: recriar a política sem a última condição (texto de antes no fim deste arquivo) e
-- drop function crm.pode_apagar_arquivo_de_resposta(text).

begin;

create or replace function crm.pode_apagar_arquivo_de_resposta(_nome text)
returns boolean
language sql
stable
security definer
set search_path to 'crm', 'public'
as $function$
  -- Primeiro a pasta da empresa de quem pede (a política já exige; aqui a função não responde
  -- nada sobre arquivo de outra empresa). Depois, coalesce: resposta das duas unidades
  -- (unidade nula) dá "q.unidade = my_unidade()" nulo, e "not (nulo)" deixaria passar. Na
  -- política "gerir" o nulo já conta como não; aqui também.
  select split_part(_nome, '/', 1) = crm.get_user_tenant_id(auth.uid())::text
     and not exists (
    select 1
      from crm.quick_replies q
     where q.anexo_caminho = _nome
       and not coalesce(
         q.tenant_id = crm.get_user_tenant_id(auth.uid())
         and (not crm.tenant_unidades_isoladas() or crm.my_unidade() is null or q.unidade = crm.my_unidade()),
         false)
  );
$function$;

revoke all on function crm.pode_apagar_arquivo_de_resposta(text) from public, anon;
grant execute on function crm.pode_apagar_arquivo_de_resposta(text) to authenticated;

drop policy if exists "Respostas prontas: apagar arquivo" on storage.objects;
create policy "Respostas prontas: apagar arquivo" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'respostas-prontas'
    and (storage.foldername(name))[1] = (select crm.get_user_tenant_id(auth.uid()))::text
    and (select crm.my_tenant_has_module('atendimento'::crm.module_key))
    and ((select crm.has_role(auth.uid(), 'admin'::crm.app_role))
         or (select crm.has_role(auth.uid(), 'manager'::crm.app_role))
         or (select crm.has_role(auth.uid(), 'atendente'::crm.app_role)))
    and crm.pode_apagar_arquivo_de_resposta(name)
  );

commit;

-- Política de antes (lida do banco em 04/12/2026), para desfazer:
-- create policy "Respostas prontas: apagar arquivo" on storage.objects for delete to authenticated
--   using (bucket_id = 'respostas-prontas'
--     and (storage.foldername(name))[1] = (select crm.get_user_tenant_id(auth.uid()))::text
--     and (select crm.my_tenant_has_module('atendimento'::crm.module_key))
--     and ((select crm.has_role(auth.uid(), 'admin'::crm.app_role))
--          or (select crm.has_role(auth.uid(), 'manager'::crm.app_role))
--          or (select crm.has_role(auth.uid(), 'atendente'::crm.app_role))));
