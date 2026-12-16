-- 57: tira da origem dos anúncios os cliques que não viraram conversa (16/12/2026).
--
-- Por quê: o botão de WhatsApp do site da Lapa passou a registrar o clique de quem vem do
-- Google. Até a pessoa mandar mensagem, o Vigia guarda nesse registro o número da própria
-- clínica, e a sincronização trazia isso como se fosse um contato (1 a mais em Resultados).
--
-- Rodar DEPOIS de publicar a função anuncios-sincronizar deste mesmo PR, que deixa de trazer
-- esses cliques: antes disso, a sincronização de 2 em 2 minutos põe tudo de volta. Se a pessoa
-- mandar mensagem mais tarde, o contato entra normalmente, com o número dela.

delete from crm.anuncio_origem
 where plataforma = 'google' and telefone = '5511944682121';
