import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth, isIT } from "./auth.jsx";
import Layout from "./components/Layout.jsx";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Inventory from "./pages/Inventory.jsx";
import Office from "./pages/Office.jsx";
import Devices from "./pages/Devices.jsx";
import Tickets from "./pages/Tickets.jsx";
import Workflows from "./pages/Workflows.jsx";
import Reports from "./pages/Reports.jsx";

function Boot() {
  return (
    <div className="boot">
      <div className="boot-mark" />
      <p>Connecting to Meridian ITOPS…</p>
    </div>
  );
}

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Boot />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function ITOnly({ children }) {
  const { user } = useAuth();
  if (!isIT(user)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/office" element={<Office />} />
        <Route
          path="/inventory"
          element={
            <ITOnly>
              <Inventory />
            </ITOnly>
          }
        />
        <Route
          path="/devices"
          element={
            <ITOnly>
              <Devices />
            </ITOnly>
          }
        />
        <Route path="/tickets" element={<Tickets />} />
        <Route
          path="/workflows"
          element={
            <ITOnly>
              <Workflows />
            </ITOnly>
          }
        />
        <Route
          path="/reports"
          element={
            <ITOnly>
              <Reports />
            </ITOnly>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
