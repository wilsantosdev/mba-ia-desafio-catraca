import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { TopBar } from './components/TopBar';
import { OrganizerGuard } from './components/OrganizerGuard';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { MyTicketsPage } from './pages/MyTicketsPage';
import { OrganizerPage } from './pages/OrganizerPage';
import { OrganizerEventManagePage } from './pages/OrganizerEventManagePage';

export function App() {
  return (
    <AuthProvider>
      <div className="container">
        <TopBar />
        <main>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/my-tickets" element={<MyTicketsPage />} />
            <Route
              path="/organizer"
              element={
                <OrganizerGuard>
                  <OrganizerPage />
                </OrganizerGuard>
              }
            />
            <Route
              path="/organizer/events/:eventId"
              element={
                <OrganizerGuard>
                  <OrganizerEventManagePage />
                </OrganizerGuard>
              }
            />
            <Route
              path="/organizer/*"
              element={
                <OrganizerGuard>
                  <OrganizerPage />
                </OrganizerGuard>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </AuthProvider>
  );
}
