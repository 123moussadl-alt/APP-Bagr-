-- 011 — Enforce official 26 CEB Bagré schools with quoted A/B/C/D and migrate legacy names
-- Idempotent: normalise les anciens noms, fusionne les doublons, supprime les lignes inutiles.
-- Ne supprime aucun compte utilisateur ni aucune note.

-- Anciennes dénominations -> 26 écoles officielles de la CEB de Bagré.
update public.schools as legacy
set name = official.name, ceb = 'BAGRÉ'
from (values
  ('École A de Bagré', 'Bagré Périmètre "A"'),
  ('École A', 'Bagré Périmètre "A"'),
  ('Bagré Centre A', 'Bagré Périmètre "A"'),
  ('École B de Bagré', 'Bagré Périmètre "B"'),
  ('École B', 'Bagré Périmètre "B"'),
  ('Bagré Centre B', 'Bagré Périmètre "B"'),
  ('École C de Bagré', 'Bagré Périmètre "C"'),
  ('École C', 'Bagré Périmètre "C"'),
  ('Bagré Centre C', 'Bagré Périmètre "C"'),
  ('École D de Bagré', 'Bagré Périmètre "D"'),
  ('École D', 'Bagré Périmètre "D"'),
  ('Bagré Centre D', 'Bagré Périmètre "D"'),
  ('École de Goudayéré', 'Goudayéré'),
  ('Boakla', 'Bouakla'),
  ('Saint Bénoît Abbé', 'Saint-Benoît-Abbé'),
  ('Saint Benoit Abbe', 'Saint-Benoît-Abbé'),
  ('Sanga Boulé', 'Sangaboulé'),
  ('Sangabouli', 'Sangaboulé'),
  ('École de Dirlakou', 'Sangaboulé'),
  ('École de Dirlakoula', 'Sangaboulé'),
  ('Dirlakou', 'Sangaboulé'),
  ('Dirlakoula', 'Sangaboulé'),
  ('Dirakou', 'Sangaboulé')
) as official(legacy_name, name)
where lower(trim(legacy.name)) = lower(trim(official.legacy_name))
  and not exists (
    select 1
    from public.schools existing
    where existing.id <> legacy.id
      and existing.name = official.name
  );

-- Fusionne les références des anciennes lignes vers l'école officielle.
update public.classes c
set school_id = official.id
from public.schools legacy
join (values
  ('École A de Bagré', 'Bagré Périmètre "A"'), ('École A', 'Bagré Périmètre "A"'), ('Bagré Centre A', 'Bagré Périmètre "A"'),
  ('École B de Bagré', 'Bagré Périmètre "B"'), ('École B', 'Bagré Périmètre "B"'), ('Bagré Centre B', 'Bagré Périmètre "B"'),
  ('École C de Bagré', 'Bagré Périmètre "C"'), ('École C', 'Bagré Périmètre "C"'), ('Bagré Centre C', 'Bagré Périmètre "C"'),
  ('École D de Bagré', 'Bagré Périmètre "D"'), ('École D', 'Bagré Périmètre "D"'), ('Bagré Centre D', 'Bagré Périmètre "D"'),
  ('École de Goudayéré', 'Goudayéré'), ('Boakla', 'Bouakla'),
  ('Saint Bénoît Abbé', 'Saint-Benoît-Abbé'), ('Saint Benoit Abbe', 'Saint-Benoît-Abbé'),
  ('Sanga Boulé', 'Sangaboulé'), ('Sangabouli', 'Sangaboulé'),
  ('École de Dirlakou', 'Sangaboulé'), ('École de Dirlakoula', 'Sangaboulé'),
  ('Dirlakou', 'Sangaboulé'), ('Dirlakoula', 'Sangaboulé'), ('Dirakou', 'Sangaboulé')
) as map(legacy_name, official_name) on lower(trim(legacy.name)) = lower(trim(map.legacy_name))
join public.schools official on official.name = map.official_name
where c.school_id = legacy.id
  and legacy.id <> official.id;

update public.students st
set school_id = official.id
from public.schools legacy
join (values
  ('École A de Bagré', 'Bagré Périmètre "A"'), ('École A', 'Bagré Périmètre "A"'), ('Bagré Centre A', 'Bagré Périmètre "A"'),
  ('École B de Bagré', 'Bagré Périmètre "B"'), ('École B', 'Bagré Périmètre "B"'), ('Bagré Centre B', 'Bagré Périmètre "B"'),
  ('École C de Bagré', 'Bagré Périmètre "C"'), ('École C', 'Bagré Périmètre "C"'), ('Bagré Centre C', 'Bagré Périmètre "C"'),
  ('École D de Bagré', 'Bagré Périmètre "D"'), ('École D', 'Bagré Périmètre "D"'), ('Bagré Centre D', 'Bagré Périmètre "D"'),
  ('École de Goudayéré', 'Goudayéré'), ('Boakla', 'Bouakla'),
  ('Saint Bénoît Abbé', 'Saint-Benoît-Abbé'), ('Saint Benoit Abbe', 'Saint-Benoît-Abbé'),
  ('Sanga Boulé', 'Sangaboulé'), ('Sangabouli', 'Sangaboulé'),
  ('École de Dirlakou', 'Sangaboulé'), ('École de Dirlakoula', 'Sangaboulé'),
  ('Dirlakou', 'Sangaboulé'), ('Dirlakoula', 'Sangaboulé'), ('Dirakou', 'Sangaboulé')
) as map(legacy_name, official_name) on lower(trim(legacy.name)) = lower(trim(map.legacy_name))
join public.schools official on official.name = map.official_name
where st.school_id = legacy.id
  and legacy.id <> official.id;

update public.profiles p
set school_id = official.id, ecole_id = official.id, ecole_nom = official.name
from public.schools legacy
join (values
  ('École A de Bagré', 'Bagré Périmètre "A"'), ('École A', 'Bagré Périmètre "A"'), ('Bagré Centre A', 'Bagré Périmètre "A"'),
  ('École B de Bagré', 'Bagré Périmètre "B"'), ('École B', 'Bagré Périmètre "B"'), ('Bagré Centre B', 'Bagré Périmètre "B"'),
  ('École C de Bagré', 'Bagré Périmètre "C"'), ('École C', 'Bagré Périmètre "C"'), ('Bagré Centre C', 'Bagré Périmètre "C"'),
  ('École D de Bagré', 'Bagré Périmètre "D"'), ('École D', 'Bagré Périmètre "D"'), ('Bagré Centre D', 'Bagré Périmètre "D"'),
  ('École de Goudayéré', 'Goudayéré'), ('Boakla', 'Bouakla'),
  ('Saint Bénoît Abbé', 'Saint-Benoît-Abbé'), ('Saint Benoit Abbe', 'Saint-Benoît-Abbé'),
  ('Sanga Boulé', 'Sangaboulé'), ('Sangabouli', 'Sangaboulé'),
  ('École de Dirlakou', 'Sangaboulé'), ('École de Dirlakoula', 'Sangaboulé'),
  ('Dirlakou', 'Sangaboulé'), ('Dirlakoula', 'Sangaboulé'), ('Dirakou', 'Sangaboulé')
) as map(legacy_name, official_name) on lower(trim(legacy.name)) = lower(trim(map.legacy_name))
join public.schools official on official.name = map.official_name
where legacy.id <> official.id
  and (p.school_id = legacy.id or p.ecole_id = legacy.id);

update public.profiles p
set ecole_nom = map.official_name
from (values
  ('École A de Bagré', 'Bagré Périmètre "A"'), ('École A', 'Bagré Périmètre "A"'), ('Bagré Centre A', 'Bagré Périmètre "A"'),
  ('École B de Bagré', 'Bagré Périmètre "B"'), ('École B', 'Bagré Périmètre "B"'), ('Bagré Centre B', 'Bagré Périmètre "B"'),
  ('École C de Bagré', 'Bagré Périmètre "C"'), ('École C', 'Bagré Périmètre "C"'), ('Bagré Centre C', 'Bagré Périmètre "C"'),
  ('École D de Bagré', 'Bagré Périmètre "D"'), ('École D', 'Bagré Périmètre "D"'), ('Bagré Centre D', 'Bagré Périmètre "D"'),
  ('École de Goudayéré', 'Goudayéré'), ('Boakla', 'Bouakla'),
  ('Saint Bénoît Abbé', 'Saint-Benoît-Abbé'), ('Saint Benoit Abbe', 'Saint-Benoît-Abbé'),
  ('Sanga Boulé', 'Sangaboulé'), ('Sangabouli', 'Sangaboulé')
) as map(legacy_name, official_name)
where lower(trim(coalesce(p.ecole_nom, ''))) = lower(trim(map.legacy_name));

-- Supprime les anciennes lignes devenues inutiles (aucune classe, aucun élève, aucun compte lié).
delete from public.schools legacy
using public.schools official,
  (values
    ('École A de Bagré', 'Bagré Périmètre "A"'), ('École A', 'Bagré Périmètre "A"'), ('Bagré Centre A', 'Bagré Périmètre "A"'),
    ('École B de Bagré', 'Bagré Périmètre "B"'), ('École B', 'Bagré Périmètre "B"'), ('Bagré Centre B', 'Bagré Périmètre "B"'),
    ('École C de Bagré', 'Bagré Périmètre "C"'), ('École C', 'Bagré Périmètre "C"'), ('Bagré Centre C', 'Bagré Périmètre "C"'),
    ('École D de Bagré', 'Bagré Périmètre "D"'), ('École D', 'Bagré Périmètre "D"'), ('Bagré Centre D', 'Bagré Périmètre "D"'),
    ('École de Goudayéré', 'Goudayéré'), ('Boakla', 'Bouakla'),
    ('Saint Bénoît Abbé', 'Saint-Benoît-Abbé'), ('Saint Benoit Abbe', 'Saint-Benoît-Abbé'),
    ('Sanga Boulé', 'Sangaboulé'), ('Sangabouli', 'Sangaboulé'),
    ('École de Dirlakou', 'Sangaboulé'), ('École de Dirlakoula', 'Sangaboulé'),
    ('Dirlakou', 'Sangaboulé'), ('Dirlakoula', 'Sangaboulé'), ('Dirakou', 'Sangaboulé')
  ) as map(legacy_name, official_name)
where lower(trim(legacy.name)) = lower(trim(map.legacy_name))
  and official.name = map.official_name
  and legacy.id <> official.id
  and not exists (select 1 from public.classes c where c.school_id = legacy.id)
  and not exists (select 1 from public.students s where s.school_id = legacy.id)
  and not exists (select 1 from public.profiles p where p.school_id = legacy.id or p.ecole_id = legacy.id);

-- Masque les éventuelles lignes fantômes restantes.
update public.schools
set ceb = 'ARCHIVE'
where upper(trim(coalesce(ceb, ''))) = 'BAGRÉ'
  and lower(trim(name)) in (
    'dirakou', 'dirlakou', 'dirlakoula', 'école de dirlakou', 'école de dirlakoula',
    'sangabouli', 'sangaboulé', 'sanga boulé', 'zabo'
  );

-- Les 26 écoles officielles de la CEB de Bagré (orthographe exacte).
insert into public.schools (name, ceb)
select official.name, 'BAGRÉ'
from (values
  ('Bagré Périmètre "A"'),
  ('Bagré Périmètre "B"'),
  ('Bagré Périmètre "C"'),
  ('Bagré Périmètre "D"'),
  ('Bagré Peulh'),
  ('Bagré Village'),
  ('Bagré V2'),
  ('Bagré V4'),
  ('Bagré V5'),
  ('Bagré V11'),
  ('Bagré V12'),
  ('Bégassé'),
  ('Bouakla'),
  ('Douka'),
  ('Goudayéré'),
  ('Guingalé'),
  ('Hihoudé'),
  ('Ounvin'),
  ('Patta Publique'),
  ('Poussouwaka'),
  ('Kalakoudi'),
  ('Saint-Benoît-Abbé'),
  ('Sangaboulé'),
  ('Sabiloul Falah'),
  ('Sabiloul Houda'),
  ('Sabiloul Raçad')
) as official(name)
where not exists (
  select 1
  from public.schools school
  where school.name = official.name
);

update public.profiles p
set ecole_nom = s.name
from public.schools s
where (p.school_id = s.id or p.ecole_id = s.id)
  and coalesce(p.ecole_nom, '') <> s.name;
