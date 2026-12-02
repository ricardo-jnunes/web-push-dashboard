import OptIn from './pages/OptIn.jsx';
import Admin from './pages/Admin.jsx';

// Roteamento mínimo: "/admin" abre o dashboard; qualquer outra rota abre a página de opt-in.
export default function App() {
  const isAdmin = window.location.pathname.replace(/\/+$/, '') === '/admin';
  return isAdmin ? <Admin /> : <OptIn />;
}
