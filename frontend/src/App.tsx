import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { useLanguage } from './i18n/LanguageContext';
import LoginPage from './pages/LoginPage';
import AdminClientsPage from './modules/admin/pages/AdminClientsPage';
import AdminNotificationsPage from './pages/AdminNotificationsPage';
import StageLeadsPage from './pages/StageLeadsPage';
import LeadDetailPage from './pages/LeadDetailPage';
import SearchPage from './pages/SearchPage';
import BiAnalyticsPage from './pages/BiAnalyticsPage';
import QualityControlPage from './modules/quality_control/pages/QualityControlPage';
import PredictionsPage from './modules/03_ai_predictions/pages/PredictionsPage';
import CrmNodesPage from './modules/crm_nodes/pages/CrmNodesPage';
import AnomalyDealsPage from './modules/anomaly_deals/pages/AnomalyDealsPage';
import ManagersPage from './modules/managers/pages/ManagersPage';
import TelegramBotsPage from './modules/telegram_bots/pages/TelegramBotsPage';
import CallPinsPage from './modules/call_pins/pages/CallPinsPage';
import TranscriptionPage from './modules/transcription/pages/TranscriptionPage';
import AppSidebarLayout from './components/AppSidebar';
import { FilterProvider } from './shared/context/FilterContext';
import { AiChatProvider } from './modules/ai_chat/context/AiChatContext';

function WithSidebar({ children }: { children: React.ReactNode }) {
  return (
    <FilterProvider>
      <AiChatProvider>
        <AppSidebarLayout>{children}</AppSidebarLayout>
      </AiChatProvider>
    </FilterProvider>
  );
}

export default function App() {
  const { role, loading } = useAuth();
  const { t } = useLanguage();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 p-8 flex items-center justify-center">
        {t('loading')}
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {role === 'admin' && (
        <>
          <Route path="/admin/clients" element={<WithSidebar><AdminClientsPage /></WithSidebar>} />
          <Route path="/admin/notifications" element={<WithSidebar><AdminNotificationsPage /></WithSidebar>} />
          <Route path="/admin/analytics/:accountId" element={<WithSidebar><BiAnalyticsPage /></WithSidebar>} />
          <Route path="/admin/bi/:accountId" element={<WithSidebar><BiAnalyticsPage /></WithSidebar>} />
          <Route path="/admin/managers/:accountId" element={<WithSidebar><ManagersPage /></WithSidebar>} />
          <Route path="/admin/stats/:accountId" element={<WithSidebar><BiAnalyticsPage defaultTab="time_stages" /></WithSidebar>} />
          <Route path="/admin/stage/:stageId" element={<WithSidebar><StageLeadsPage /></WithSidebar>} />
          <Route path="/admin/lead/:leadId" element={<WithSidebar><LeadDetailPage /></WithSidebar>} />
          <Route path="/admin/search/:accountId" element={<WithSidebar><SearchPage /></WithSidebar>} />
          <Route path="/admin/qc/:accountId" element={<WithSidebar><QualityControlPage /></WithSidebar>} />
          <Route path="/admin/quality/:accountId" element={<WithSidebar><QualityControlPage /></WithSidebar>} />
          <Route path="/admin/predictions/:accountId" element={<WithSidebar><PredictionsPage /></WithSidebar>} />
          <Route path="/admin/crm-nodes/:accountId" element={<WithSidebar><CrmNodesPage /></WithSidebar>} />
          <Route path="/admin/anomaly-deals/:accountId" element={<WithSidebar><AnomalyDealsPage /></WithSidebar>} />
          <Route path="/admin/telegram-bots/:accountId" element={<WithSidebar><TelegramBotsPage /></WithSidebar>} />
          <Route path="/admin/call-pins/:accountId" element={<WithSidebar><CallPinsPage /></WithSidebar>} />
          <Route path="/admin/transcription/:accountId" element={<WithSidebar><TranscriptionPage /></WithSidebar>} />
        </>
      )}
      {role === 'viewer' && (
        <>
          <Route path="/analytics" element={<WithSidebar><BiAnalyticsPage /></WithSidebar>} />
          <Route path="/bi" element={<WithSidebar><BiAnalyticsPage /></WithSidebar>} />
          <Route path="/managers" element={<WithSidebar><ManagersPage /></WithSidebar>} />
          <Route path="/stats" element={<WithSidebar><BiAnalyticsPage defaultTab="time_stages" /></WithSidebar>} />
          <Route path="/stage/:stageId" element={<WithSidebar><StageLeadsPage /></WithSidebar>} />
          <Route path="/lead/:leadId" element={<WithSidebar><LeadDetailPage /></WithSidebar>} />
          <Route path="/search" element={<WithSidebar><SearchPage /></WithSidebar>} />
          <Route path="/qc" element={<WithSidebar><QualityControlPage /></WithSidebar>} />
          <Route path="/quality" element={<WithSidebar><QualityControlPage /></WithSidebar>} />
          <Route path="/predictions" element={<WithSidebar><PredictionsPage /></WithSidebar>} />
          <Route path="/crm-nodes" element={<WithSidebar><CrmNodesPage /></WithSidebar>} />
          <Route path="/anomaly-deals" element={<WithSidebar><AnomalyDealsPage /></WithSidebar>} />
          <Route path="/telegram-bots" element={<WithSidebar><TelegramBotsPage /></WithSidebar>} />
          <Route path="/call-pins" element={<WithSidebar><CallPinsPage /></WithSidebar>} />
          <Route path="/transcription" element={<WithSidebar><TranscriptionPage /></WithSidebar>} />
        </>
      )}
      <Route
        path="*"
        element={<Navigate to={role === 'admin' ? '/admin/clients' : role === 'viewer' ? '/bi' : '/login'} replace />}
      />
    </Routes>
  );
}
