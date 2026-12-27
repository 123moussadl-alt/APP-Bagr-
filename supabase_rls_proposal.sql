-- ============================================================================
-- PROPOSITION DE REGLES DE SECURITE (RLS) PAR ROLE - NON APPLIQUEES
-- ============================================================================
-- Statut : PROPOSITION. Aucune de ces politiques n'est appliquee.
-- A appliquer uniquement apres revue et accord explicite.
-- L'application actuelle s'appuie sur le code (canWrite, WRITE_ROLES) et le
-- verrouillage de l'annee scolaire ; la base elle-meme est permissive
-- (using (true)) pour les tables metier.
--
-- Roles metier (voir src/utils/permissions.js) :
--   WRITE_ROLES : titulaire, directeur, encadreur, chef_ceb, chef_personnel,
--                 statisticien, responsable_examens, super_admin, agent_bureau_ceb,
--                 mutuelle
--   ADMIN_ROLES : chef_ceb, super_admin, chef_personnel
--
-- Ecart constate : les politiques actuelles (supabase_sync_final.sql) utilisent
-- `using (true)` / `with check (true)` pour students, grades, classes, matieres,
-- notes, presences, examens, mutuelle, etc. Tout utilisateur authentifie peut
-- donc lire/ecrire toute donnee. Les restrictions par role ne sont pas dans la
-- base.
--
-- Proposition : restreindre l'ECRITURE aux WRITE_ROLES et la SUPPRESSION aux
-- ADMIN_ROLES, sans changer la lecture (pour ne pas casser les vues).
-- Le perimetre par ecole/classe reste assure par le code applicatif.
-- ============================================================================

-- Helper : liste des roles autorises a ecrire (alignee sur WRITE_ROLES).
-- (Deja disponible via public.current_agent_app_role().)

-- ---------- students ----------
drop policy if exists students_write_roles on public.students;
create policy students_write_roles on public.students
  for insert to authenticated
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));
drop policy if exists students_update_roles on public.students;
create policy students_update_roles on public.students
  for update to authenticated
  using (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ))
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));
drop policy if exists students_delete_admins on public.students;
create policy students_delete_admins on public.students
  for delete to authenticated
  using (public.current_agent_app_role() in ('chef_ceb','super_admin','chef_personnel'));

-- ---------- grades / notes ----------
drop policy if exists grades_write_roles on public.grades;
create policy grades_write_roles on public.grades
  for insert to authenticated
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));
drop policy if exists grades_update_roles on public.grades;
create policy grades_update_roles on public.grades
  for update to authenticated
  using (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ))
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));
drop policy if exists grades_delete_admins on public.grades;
create policy grades_delete_admins on public.grades
  for delete to authenticated
  using (public.current_agent_app_role() in ('chef_ceb','super_admin','chef_personnel'));

-- ---------- classes ----------
drop policy if exists classes_write_roles on public.classes;
create policy classes_write_roles on public.classes
  for insert to authenticated
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));
drop policy if exists classes_update_roles on public.classes;
create policy classes_update_roles on public.classes
  for update to authenticated
  using (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ))
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));
drop policy if exists classes_delete_admins on public.classes;
create policy classes_delete_admins on public.classes
  for delete to authenticated
  using (public.current_agent_app_role() in ('chef_ceb','super_admin','chef_personnel'));

-- ---------- matieres ----------
drop policy if exists matieres_write_roles on public.matieres;
create policy matieres_write_roles on public.matieres
  for all to authenticated
  using (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ))
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));

-- ---------- presences ----------
drop policy if exists presences_write_roles on public.presences;
create policy presences_write_roles on public.presences
  for all to authenticated
  using (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ))
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));

-- ---------- notes (table generique) ----------
drop policy if exists notes_write_roles on public.notes;
create policy notes_write_roles on public.notes
  for all to authenticated
  using (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ))
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));

-- ---------- examens blancs ----------
drop policy if exists exam_blancs_write_roles on public.exam_blancs;
create policy exam_blancs_write_roles on public.exam_blancs
  for all to authenticated
  using (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ))
  with check (public.current_agent_app_role() in (
    'titulaire','directeur','encadreur','chef_ceb','chef_personnel',
    'statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'
  ));

-- ---------- mutuelle ----------
drop policy if exists mutuelle_write_roles on public.mutuelle_cotisations;
create policy mutuelle_write_roles on public.mutuelle_cotisations
  for all to authenticated
  using (public.current_agent_app_role() in ('mutuelle','chef_ceb','super_admin','chef_personnel','directeur'))
  with check (public.current_agent_app_role() in ('mutuelle','chef_ceb','super_admin','chef_personnel','directeur'));

-- ---------- profiles : role reserve a la RPC admin_update_profile (deja en place) ----------
-- Aucun changement propose ici : le grant update exclut deja la colonne role.

-- ============================================================================
-- AVERTISSEMENT : ces politiques sont une proposition. Les appliquer sans
-- tests complets peut bloquer l'application. Ne pas appliquer sans accord.
-- ============================================================================