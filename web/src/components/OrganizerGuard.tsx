import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function OrganizerGuard({ children }: { children: ReactNode }) {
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
        <h2>Acesso negado</h2>
        <p>
          Esta área é restrita a organizadores. Faça login com uma conta de
          organizador para continuar.
        </p>
        <p>
          <Link to="/login">Entrar</Link>
        </p>
      </section>
    );
  }

  if (user.role !== 'organizer') {
    return (
      <section className="card" role="alert">
        <h2>Acesso negado</h2>
        <p>
          Sua conta não possui permissão para acessar a área do organizador.
        </p>
        <p>
          <Link to="/">Voltar para a vitrine</Link>
        </p>
      </section>
    );
  }

  return <>{children}</>;
}
