import { useAuth } from '../context/AuthContext';

export function OrganizerPage() {
  const { user } = useAuth();

  return (
    <section className="card">
      <h2>Área do Organizador</h2>
      <p>Bem-vindo(a), {user?.name}.</p>
      <p>Gerencie seus eventos nesta área.</p>
    </section>
  );
}
