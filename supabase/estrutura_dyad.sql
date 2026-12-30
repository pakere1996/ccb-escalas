-- Referência de estrutura do Dyad. Usar apenas em uma cópia isolada e conferida.
-- Fornecer $1 como o identificador textual de UMA comum, por parâmetro da consulta.
-- Fornecer $2 como o ID da congregação de destino já conferido na tabela de correspondência.
-- Não inclui pessoas, acessos, mensagens nem designações. Não cria objetos.
select jsonb_build_object(
  'formato','ccb-estrutura/v1', 'destino',$2::text,
  'comum',jsonb_build_object('id',c.id::text,'nome',c.nome),
  'cargos',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', f.id::text, 'nome', f.nome,
      'postos',coalesce((
        select jsonb_agg(jsonb_build_object('id',p.id::text,'nome',p.nome) order by p.nome,p.id)
        from public.postos p where p.funcao_id=f.id and p.ativo
      ),'[]'::jsonb)
    ) order by f.nome,f.id)
    from public.funcoes f where f.ativo and exists (
      select 1 from public.comum_cargo cc where cc.comum_id=c.id and cc.cargo_id=f.id
    )
  ),'[]'::jsonb),
  'tipos_servico',coalesce((
    select jsonb_agg(jsonb_build_object('id',t.id::text,'nome',t.nome) order by t.nome,t.id)
    from public.tipos_servico t where t.ativo and exists (
      select 1 from public.dias_servico d where d.comum_id=c.id and d.tipo_servico_id=t.id and d.ativo
    )
  ),'[]'::jsonb),
  'dias_servico',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',d.id::text, 'tipo_servico_id', d.tipo_servico_id::text, 'dia_semana',d.dia_semana,
      'ordinal',d.ordinal, 'hora_inicio',to_char(d.hora_inicio,'HH24:MI'), 'hora_fim',to_char(d.hora_fim,'HH24:MI')
    ) order by d.dia_semana,d.ordinal,d.hora_inicio,d.id)
    from public.dias_servico d
    join public.tipos_servico t on t.id=d.tipo_servico_id and t.ativo
    where d.comum_id=c.id and d.ativo
  ),'[]'::jsonb)
) as estrutura
from public.comum_congregacao c where c.id::text=$1 and c.ativo;
