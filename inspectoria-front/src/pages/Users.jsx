import { useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import Desplegable from '../components/ui/Desplegable.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import TablaGestion from '../components/ui/TablaGestion.jsx';
import { crearUsuario, editarUsuario, eliminarUsuario, getUsuarios } from '../servicios/api.js';
import { useAuth } from '../contextos/auth.jsx';
import { useAvisos } from '../contextos/avisos.jsx';

// embebido: se muestra dentro de Ajustes → Usuarios (sin su propio encabezado de página)
export default function Users({ embebido = false }) {
  const { usuario: usuarioActual } = useAuth();
  const avisar = useAvisos();
  const [usuarios, setUsuarios] = useState([]);
  const [nombre, setNombre] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [rol, setRol] = useState('inspector');
  const [activo, setActivo] = useState(true);
  const [editando, setEditando] = useState(null);
  const [msg, setMsg] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = async () => {
    try {
      const data = await getUsuarios();
      setUsuarios(data.usuarios || []);
    } catch (err) {
      setMsg({ ok: false, texto: err.code === 'SIN_PERMISO' ? 'No tienes permiso para esta acción.' : err.message });
    }
  };

  useEffect(() => { cargar(); }, []);

  const limpiar = () => {
    setNombre('');
    setPass('');
    setPass2('');
    setRol('inspector');
    setActivo(true);
    setEditando(null);
  };

  const guardar = async (e) => {
    e.preventDefault();
    if (!nombre.trim()) return setMsg({ ok: false, texto: 'Completa el nombre de usuario.' });
    if (!editando && (!pass || pass !== pass2)) return setMsg({ ok: false, texto: 'Completa y confirma la contraseña.' });
    setEnviando(true);
    setMsg(null);
    try {
      if (editando) {
        const cambios = { nombre: nombre.trim(), rol, activo };
        if (pass) cambios.password = pass;
        await editarUsuario(editando.nombre, cambios);
        avisar({ tipo: 'ok', texto: 'Usuario actualizado.' });
      } else {
        await crearUsuario(nombre.trim(), pass, rol, activo);
        avisar({ tipo: 'ok', texto: `Usuario "${nombre.trim()}" creado.` });
      }
      limpiar();
      await cargar();
    } catch (err) {
      setMsg({
        ok: false,
        texto: err.code === 'SIN_PERMISO'
          ? 'No tienes permiso para esta acción.'
          : err.code === 'ULTIMO_ADMIN'
            ? 'No puedes desactivar, degradar o eliminar al último administrador activo.'
            : err.message,
      });
    } finally {
      setEnviando(false);
    }
  };

  const editar = (usuario) => {
    setEditando(usuario);
    setNombre(usuario.nombre);
    setRol(usuario.rol);
    setActivo(usuario.activo);
    setPass('');
    setPass2('');
    setMsg(null);
  };

  const eliminar = async (usuario) => {
    if (!window.confirm(`¿Eliminar al usuario "${usuario.nombre}"?`)) return;
    try {
      await eliminarUsuario(usuario.nombre);
      avisar({ tipo: 'ok', texto: `Usuario "${usuario.nombre}" eliminado.` });
      if (editando?.nombre === usuario.nombre) limpiar();
      await cargar();
    } catch (err) {
      setMsg({
        ok: false,
        texto: err.code === 'ULTIMO_ADMIN'
          ? 'No puedes desactivar, degradar o eliminar al último administrador activo.'
          : err.code === 'SIN_PERMISO'
            ? 'No tienes permiso para esta acción.'
            : err.message,
      });
    }
  };

  return (
    <>
      {!embebido && <EncabezadoPagina titulo="Usuarios" subtitulo="Cuentas que pueden ingresar al sistema" />}
      <div className="cols2">
        <form className="form card" onSubmit={guardar}>
          <h2>{editando ? 'Editar usuario' : 'Nuevo usuario'}</h2>
          <div className="field">
            <label htmlFor="usuario-nombre">Usuario</label>
            <input id="usuario-nombre" className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="usuario-rol">Rol</label>
            <Desplegable id="usuario-rol" valor={rol} onChange={setRol} etiqueta="Rol"
              opciones={[{ valor: 'inspector', label: 'Inspector' }, { valor: 'admin', label: 'Administrador' }]} />
          </div>
          <label className="row" style={{ justifyContent: 'flex-start', fontSize: '.85rem' }}>
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
            Usuario activo
          </label>
          <div className="field">
            <label htmlFor="usuario-pass">{editando ? 'Nueva contraseña (opcional)' : 'Contraseña (mínimo 8 caracteres)'}</label>
            <input id="usuario-pass" type="password" className="input" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" />
          </div>
          {editando ? null : (
            <div className="field">
              <label htmlFor="usuario-pass2">Repetir contraseña</label>
              <input id="usuario-pass2" type="password" className="input" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" />
            </div>
          )}
          {msg && <p role={msg.ok ? 'status' : 'alert'} style={{ color: msg.ok ? 'var(--ok)' : 'var(--bad)', fontSize: '.9rem' }}>{msg.texto}</p>}
          <div className="row">
            <button className="btn" disabled={enviando}>{enviando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear usuario'}</button>
            {editando && <button type="button" className="btn ghost" onClick={limpiar}>Cancelar</button>}
          </div>
        </form>

        <section className="card">
          <div className="card-cab"><h2>Cuentas</h2></div>
          {/* Editar y eliminar desde el ⋮ de cada fila; la cuenta propia no se puede eliminar */}
          <TablaGestion
            etiqueta="Usuarios del sistema"
            filas={usuarios}
            clave={(u) => u.id}
            vacio="No hay usuarios."
            pestanas={[
              { id: 'todos', label: 'Todos' },
              { id: 'activos', label: 'Activos', filtro: (u) => u.activo },
              { id: 'inactivos', label: 'Inactivos', filtro: (u) => !u.activo },
            ]}
            columnas={[
              {
                id: 'nombre', titulo: 'Usuario', ordenable: true, valor: (u) => u.nombre,
                render: (u) => <b>{u.nombre}{u.nombre === usuarioActual && <span className="muted"> (tú)</span>}</b>,
              },
              {
                id: 'rol', titulo: 'Rol', ordenable: true, valor: (u) => (u.rol === 'admin' ? 'Administrador' : 'Inspector'),
                render: (u) => <span className="tag">{u.rol === 'admin' ? 'Administrador' : 'Inspector'}</span>,
              },
              {
                id: 'estado', titulo: 'Estado', ordenable: true, valor: (u) => (u.activo ? 'Activo' : 'Inactivo'),
                render: (u) => <span className={`tag ${u.activo ? 'ok' : ''}`}>{u.activo ? 'Activo' : 'Inactivo'}</span>,
              },
            ]}
            accionesFila={(u) => [
              { id: 'editar', label: 'Editar', Icono: Pencil, onClick: () => editar(u) },
              u.nombre !== usuarioActual && { id: 'eliminar', label: 'Eliminar', Icono: Trash2, peligro: true, onClick: () => eliminar(u) },
            ]}
          />
        </section>
      </div>
    </>
  );
}
