import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function TopBar() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <header className="topbar">
      <h1 style={{ margin: 0, fontSize: '1.4rem' }}>
        <Link to="/" style={{ color: '#18181b' }}>
          Catraca
        </Link>
      </h1>
      <nav aria-label="Navegação principal">
        <Link to="/">Vitrine</Link>
        {!loading && user?.role === 'participant' && (
          <Link to="/my-tickets">Meus ingressos</Link>
        )}
        {!loading && user?.role === 'organizer' && (
          <Link to="/organizer">Área do Organizador</Link>
        )}
        {!loading && !user && (
          <>
            <Link to="/login">Entrar</Link>
            <Link to="/register">Cadastrar</Link>
          </>
        )}
        {!loading && user && (
          <>
            <span className="badge">{user.name}</span>
            <button
              type="button"
              className="secondary"
              onClick={handleLogout}
            >
              Sair
            </button>
          </>
        )}
      </nav>
    </header>
  );
}
