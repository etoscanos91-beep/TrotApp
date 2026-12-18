#!/usr/bin/env bash
# Pruebas de Eventos y Pensión en un Postgres LOCAL (nunca en Supabase).
# Uso: bash supabase/pruebas/correr_pruebas.sh   (necesita Postgres 16+ y el usuario postgres)
set -u
cd "$(dirname "$0")/.."
DIR=$(pwd); TMP=$(mktemp -d); chmod 755 "$TMP"
(cat pruebas/supabase_simulado.sql; for f in $(ls migrations/*.sql | sort); do cat "$f"; done) > "$TMP/todo.sql"
cp pruebas/*.sql "$TMP/"; chmod 644 "$TMP"/*.sql
reset() { su postgres -c "dropdb --if-exists trot_pruebas; createdb trot_pruebas; psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $TMP/todo.sql" 2>&1 | grep -i error; }

echo "== 1) Todas las migraciones, dos veces seguidas"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261215000000_eventos_mvp.sql" 2>&1 | grep -i error

echo "== 2) Flujo completo (revisa que los ERROR sean los esperados, marcados con 'falla' en el archivo)"
su postgres -c "psql -q trot_pruebas -f $TMP/eventos_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 3) 50 personas se inscriben al mismo segundo en un cupo de 20"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $TMP/eventos_concurrencia_preparar.sql"
SLOT=$(su postgres -c "psql -tAq trot_pruebas -c 'select id from ev_slots'")
START=$(date -u -d '+4 seconds' '+%Y-%m-%d %H:%M:%S+00')
for i in $(seq 1 50); do U=00000000-0000-0000-0001-$(printf %012d $i)
  su postgres -c "psql -tAq trot_pruebas -c \"select pg_sleep_until('$START')\" -c \"set role authenticated\" -c \"select set_config('request.jwt.claim.sub','$U',false)\" -c \"select status from ev_register('$SLOT')\"" > "$TMP/out_$i.txt" 2>&1 &
done; wait
cat "$TMP"/out_*.txt | grep -v '^$' | grep -v '^0000' | sort | uniq -c
su postgres -c "psql -q trot_pruebas -c \"select (select max(requested_at) from ev_entries where status='confirmada') < (select min(requested_at) from ev_entries where status='en_espera') as orden_justo\""

echo "== 4) Deshacer y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261215000000_eventos_mvp_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261215000000_eventos_mvp.sql" 2>&1 | grep -i error
echo "== 5) Pensión: dietas, entregas y personal (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261217000000_pension_alimentacion.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/pension_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 6) Deshacer pensión y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261217000000_pension_alimentacion_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261217000000_pension_alimentacion.sql" 2>&1 | grep -i error
echo "== 7) Logos de lugares (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261218000000_logos_lugares.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/logos_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 8) Deshacer logos y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261218000000_logos_lugares_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261218000000_logos_lugares.sql" 2>&1 | grep -i error
echo "== 9) Foto y encuadre desde la pensión (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261219000000_foto_encuadre.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/foto_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 10) Deshacer foto y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261219000000_foto_encuadre_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261219000000_foto_encuadre.sql" 2>&1 | grep -i error
echo "== 11) Bitácora del personal de la pensión (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261220000000_bitacora_personal_pension.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/bitacora_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 12) Deshacer bitácora del personal y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261220000000_bitacora_personal_pension_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261220000000_bitacora_personal_pension.sql" 2>&1 | grep -i error
echo "== 13) Perfil de la cuenta (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261221000000_perfiles_cuenta.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/perfiles_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 14) Deshacer perfil y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261221000000_perfiles_cuenta_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261221000000_perfiles_cuenta.sql" 2>&1 | grep -i error
echo "== 15) Pagos de la pensión (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261222000000_pagos_pension.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/pagos_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 16) Deshacer pagos y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261222000000_pagos_pension_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261222000000_pagos_pension.sql" 2>&1 | grep -i error
echo "== 17) El caballerango cambia la dieta (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261223000000_dieta_personal.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/dieta_personal_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 18) Deshacer dieta del personal y volver a aplicar"
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261223000000_dieta_personal_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261223000000_dieta_personal.sql" 2>&1 | grep -i error
echo "== 19) Inscripción con expediente, comprobante, folio, aviso al dueño y horarios (dos veces la migración; revisa que los ERROR sean los marcados con 'falla')"
reset; su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261224000000_eventos_expediente.sql" 2>&1 | grep -i error
su postgres -c "psql -q trot_pruebas -f $TMP/expediente_funcional.sql" 2>&1 | grep -v '^ t_as\|^------$\|^ $\|^(1 row)$\|^$'

echo "== 20) Deshacer expediente, regresar eventos y volver a aplicar"
su postgres -c "psql -q trot_pruebas -c \"delete from storage.objects where bucket_id='event-entry-docs'\"" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/deshacer/20261224000000_eventos_expediente_deshacer.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261215000000_eventos_mvp.sql" 2>&1 | grep -i error
su postgres -c "psql -q -v ON_ERROR_STOP=1 trot_pruebas -f $DIR/migrations/20261224000000_eventos_expediente.sql" 2>&1 | grep -i error
echo "Listo"
