
-- Nuevo papel en el equipo
alter type public.member_role add value if not exists 'administrador' after 'dueno';
