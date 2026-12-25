alter table public.shopping_ad_settings
  add column ranking_deprioritized_public text[] not null
    default array['十四代','新政','而今','花陽浴','ソガペールエフィス']
    check (cardinality(ranking_deprioritized_public) <= 50),
  add column ranking_deprioritized_local text[] not null
    default array['十四代','新政','而今','花陽浴','ソガペールエフィス']
    check (cardinality(ranking_deprioritized_local) <= 50);

grant update (ranking_deprioritized_public, ranking_deprioritized_local)
on public.shopping_ad_settings to authenticated;
