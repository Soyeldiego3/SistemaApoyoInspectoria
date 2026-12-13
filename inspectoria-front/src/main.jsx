import { createRoot } from 'react-dom/client';
//import { BrowserRouter } from 'react-router-dom';
import { HashRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './contextos/auth.jsx';
import { AvisosProvider } from './contextos/avisos.jsx';
import { TemaProvider, aplicarTema, leerPreferencia } from './contextos/tema.jsx';
import ErrorBoundary from './components/ui/PantallaError.jsx';
import './index.css';

// Aplica el tema guardado antes de dibujar la app, para que no parpadee el modo oscuro al abrir.
aplicarTema(leerPreferencia());

createRoot(document.getElementById('root')).render(
  <HashRouter>
    <TemaProvider>
      <AuthProvider>
        <ErrorBoundary>
          {/* Avisos flotantes (src/contextos/avisos.jsx): disponibles en toda la app con useAvisos() */}
          <AvisosProvider>
            <App />
          </AvisosProvider>
        </ErrorBoundary>
      </AuthProvider>
    </TemaProvider>
  </HashRouter>
);
