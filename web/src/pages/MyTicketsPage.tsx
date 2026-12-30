import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function MyTicketsPage() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <section className="card">
        <p>Carregando...</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section className="card" role="alert">
        <h2>Meus ingressos</h2>
        <p>Faça login como participante para visualizar seus ingressos.</p>
        <p>
          <Link to="/login">Entrar</Link>
        </p>
      </section>
    );
  }

  if (user.role !== 'participant') {
    return (
      <section className="card" role="alert">
        <h2>Acesso restrito</h2>
        <p>A página Meus ingressos é exclusiva para participantes.</p>
      </section>
    );
  }

  return (
    <section className="card">
      <h2>Meus ingressos</h2>
      <p>Você ainda não possui ingressos.</p>
    </section>
  );
}
