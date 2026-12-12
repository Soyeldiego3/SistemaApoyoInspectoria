import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './layouts/AppLayout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Audit from './pages/Audit.jsx';
import Students from './pages/Students.jsx';
import StudentDetail from './pages/StudentDetail.jsx';
import Cases from './pages/Cases.jsx';
import CaseDetail from './pages/CaseDetail.jsx';
import Settings from './pages/Settings.jsx';
import Charts from './pages/Charts.jsx';
import { getToken } from './servicios/api.js';
import { useAuth } from './contextos/auth.jsx';

// Guía de estilo del rediseño: solo en desarrollo (npm run dev). En el build, import.meta.env.DEV es
// false y la página no se incluye en la app empaquetada.
const GuiaEstilo = import.meta.env.DEV ? lazy(() => import('./pages/GuiaEstilo.jsx')) : null;

function Protected({ children }) {
  const { cargando } = useAuth();
  if (cargando) return null;
  return getToken() ? children : <Navigate to="/login" replace />;
}

function AdminGuard({ children }) {
  const { esAdmin } = useAuth();
  return esAdmin ? children : <Navigate to="/" replace state={{ aviso: 'No tienes permiso para esta acción.' }} />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protected><AppLayout /></Protected>}>
        <Route index element={<Dashboard />} />
        <Route path="auditar" element={<Audit />} />
        <Route path="casos" element={<Cases />} />
        <Route path="casos/:id" element={<CaseDetail />} />
        <Route path="alumnos" element={<Students />} />
        <Route path="alumnos/:rut" element={<StudentDetail />} />
        <Route path="graficos" element={<Charts />} />
        {/* La antigua página Datos: la sincronización está en Ajustes y exportar/importar en Inicio y Alumnos */}
        <Route path="datos" element={<Navigate to="/ajustes?seccion=sincronizacion" replace />} />
        {/* Usuarios ahora es una subsección de Ajustes (solo administrador) */}
        <Route path="usuarios" element={<AdminGuard><Navigate to="/ajustes?seccion=usuarios" replace /></AdminGuard>} />
        <Route path="ajustes" element={<Settings />} />
        {GuiaEstilo && <Route path="guia" element={<Suspense fallback={null}><GuiaEstilo /></Suspense>} />}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
