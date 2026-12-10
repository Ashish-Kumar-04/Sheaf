import { Route, Routes, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { I18nProvider } from "./i18n";
import { Navbar } from "./components/Navbar";
import { Footer } from "./components/Footer";
import Home from "./pages/Home";
import ToolPage from "./pages/ToolPage";
import HistoryPage from "./pages/HistoryPage";
import DeveloperPage from "./pages/DeveloperPage";
import Static from "./pages/Static";
import { useApp } from "./store/app";

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  const refreshSession = useApp((s) => s.refreshSession);
  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  return (
    <I18nProvider>
      <ScrollTop />
      <Navbar />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tool/:id" element={<ToolPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/developer" element={<DeveloperPage />} />
          <Route path="/:page" element={<Static />} />
        </Routes>
      </main>
      <Footer />
    </I18nProvider>
  );
}
