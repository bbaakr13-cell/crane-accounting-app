import StorageManagerPage from '@/pages/StorageManagerPage';
import { useEffect, useState } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';

import { DashboardPage } from '@/pages/DashboardPage';
import { SimpleHomePage } from '@/pages/SimpleHomePage';
import { CommandCenterPage } from '@/pages/CommandCenterPage';
import { ControlHubPage } from '@/pages/ControlHubPage';
import { TransactionsPage } from '@/pages/TransactionsPage';
import { AddPage } from '@/pages/AddPage';
import { AddEquipmentPage } from '@/pages/AddEquipmentPage';
import { EditEquipmentPage } from '@/pages/EditEquipmentPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { CustomersOpportunitiesPage } from '@/pages/CustomersOpportunitiesPage';
import { CustomerDetailPage } from '@/pages/CustomerDetailPage';
import { EquipmentPage } from '@/pages/EquipmentPage';
import { EquipmentDetailPage } from '@/pages/EquipmentDetailPage';
import { EquipmentDocumentsPage } from '@/pages/EquipmentDocumentsPage';
import { MonthlyDetailPage } from '@/pages/MonthlyDetailPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { InvoicesPage } from '@/pages/InvoicesPage-2-final-polished-FINAL';
import { WorkInvoicePage } from '@/pages/WorkInvoicePage';
import { RentalInvoicePage } from '@/pages/RentalInvoicePage';
import { SettingsPage } from '@/pages/SettingsPage';
import { DailyCalculatorPage } from '@/pages/DailyCalculatorPage';
import { DailyTripsPage } from '@/pages/DailyTripsPage';
import { DriverEquipmentExpensesPage } from '@/pages/DriverEquipmentExpensesPage';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { CalculatorPage } from '@/pages/CalculatorPage';
import { DriversPage } from '@/pages/DriversPage-1';
import { ContractsPage } from '@/pages/ContractsPage';
import { OperatorQualificationPage } from '@/pages/OperatorQualificationPage';
import { QuotationPage } from '@/pages/QuotationPage';
import { QuotationProPage } from '@/pages/QuotationProPage';
import { PartnersPage } from '@/pages/PartnersPage';
import { FinancialWithdrawalsPage } from '@/pages/FinancialWithdrawalsPage';
import { ReceivablesPage } from '@/pages/ReceivablesPage';
import { ReceivablesRemindersPage } from '@/pages/ReceivablesRemindersPage';
import AboutPage from '@/pages/AboutPage';
import { BackupPage } from '@/pages/BackupPage';
import { RecycleBinPage } from '@/pages/RecycleBinPage';
import { AIAssistantPage } from '@/pages/AIAssistantPage';
import { OpportunityRadarPage } from '@/pages/OpportunityRadarPage';
import { MarketingCenterPage } from '@/pages/MarketingCenterPage';
import { WhatsAppMonitorPage } from '@/pages/WhatsAppMonitorPage';
import { AppLockScreen } from '@/components/AppLockScreen';
import { runAutomaticBackup } from '@/lib/backup';
import { isAppLockEnabled } from '@/lib/appLock';
import { authenticateBiometric, biometricExitEnabled, isBiometricPromptActive } from '@/lib/biometricLock';
import { installRecycleBinAutoGuard } from '@/lib/recycleBin';

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const showBackButton = location.pathname !== '/';

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let subscription: { remove: () => Promise<void> } | undefined;
    void LocalNotifications.addListener('localNotificationActionPerformed', () => {
      if (active) navigate('/command-center');
    }).then(listener => { if (active) subscription = listener; else void listener.remove(); }).catch(() => undefined);
    return () => { active = false; void subscription?.remove(); };
  }, [navigate]);


  const [showExitHint, setShowExitHint] = useState(false);
  const [lastBackPress, setLastBackPress] = useState(0);
  const [locked, setLocked] = useState(() => isAppLockEnabled());

  useEffect(()=>{const lock=()=>{if(isAppLockEnabled())setLocked(true);};window.addEventListener('bakr-lock-now',lock);return()=>window.removeEventListener('bakr-lock-now',lock);},[]);
  useEffect(() => {
    installRecycleBinAutoGuard();
  }, []);

  useEffect(() => {
    runAutomaticBackup();
  }, []);

  useEffect(() => {
    let listener: { remove: () => Promise<void> } | null = null;

    const setup = async () => {
      listener = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive && isAppLockEnabled() && !isBiometricPromptActive()) {
          setLocked(true);
        }
      });
    };

    setup();

    return () => {
      listener?.remove();
    };
  }, []);

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  useEffect(() => {
    let exitHintTimer: ReturnType<typeof setTimeout> | undefined;
    let activeListener: { remove: () => Promise<void> } | undefined;

    const setupBackButton = async () => {
      const listener = await CapacitorApp.addListener('backButton', () => {
        if (locked || isBiometricPromptActive()) return;

        if (location.pathname !== '/') {
          navigate(-1);
          return;
        }

        const now = Date.now();

        if (now - lastBackPress < 2000) {
          if(isAppLockEnabled()&&biometricExitEnabled()){
            void authenticateBiometric('تأكيد الخروج من BAKR PRO').then(()=>{setLocked(true);return CapacitorApp.exitApp();}).catch(()=>{setShowExitHint(false);setLastBackPress(0);});
          }else{if(isAppLockEnabled())setLocked(true);void CapacitorApp.exitApp();}
          return;
        }

        setLastBackPress(now);
        setShowExitHint(true);

        if (exitHintTimer) clearTimeout(exitHintTimer);

        exitHintTimer = setTimeout(() => {
          setShowExitHint(false);
        }, 1800);
      });

      activeListener = listener;
    };

    setupBackButton();

    return () => {
      if (exitHintTimer) clearTimeout(exitHintTimer);
      activeListener?.remove();
    };
  }, [location.pathname, navigate, lastBackPress, locked]);

  if (locked) {
    return <AppLockScreen onUnlock={() => setLocked(false)} />;
  }

  return (
    <>
      {showBackButton && (
        <button
          type="button"
          onClick={handleBack}
          aria-label="رجوع"
          style={{
            position: 'fixed',
            top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
            left: 14,
            zIndex: 9999,
            width: 44,
            height: 44,
            borderRadius: 14,
            border: '1px solid rgba(255,255,255,0.16)',
            background: 'rgba(10, 25, 48, 0.94)',
            color: '#ffffff',
            fontSize: 24,
            fontWeight: 900,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 8px 24px rgba(0,0,0,0.24)',
            cursor: 'pointer',
          }}
        >
          ←
        </button>
      )}

      {showExitHint && (
        <div
          role="status"
          style={{
            position: 'fixed',
            left: '50%',
            bottom: 'calc(env(safe-area-inset-bottom, 0px) + 28px)',
            transform: 'translateX(-50%)',
            zIndex: 10000,
            background: 'rgba(15, 23, 42, 0.96)',
            color: '#ffffff',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: 14,
            padding: '11px 16px',
            fontSize: 14,
            fontWeight: 700,
            whiteSpace: 'nowrap',
            boxShadow: '0 10px 30px rgba(0,0,0,0.28)',
          }}
        >
          اضغط رجوع مرة أخرى للخروج
        </div>
      )}

      <Routes>
        <Route path="/" element={<SimpleHomePage />} />
        <Route path="/legacy-dashboard" element={<DashboardPage />} />
        <Route path="/command-center" element={<CommandCenterPage />} />
        <Route path="/control" element={<ControlHubPage />} />
        <Route path="/ai" element={<AIAssistantPage />} />
        <Route path="/opportunity-radar" element={<OpportunityRadarPage />} />
        <Route path="/marketing-center" element={<MarketingCenterPage />} />
        <Route path="/whatsapp-monitor" element={<WhatsAppMonitorPage />} />
        <Route path="/transactions" element={<TransactionsPage />} />
        <Route path="/add" element={<AddPage />} />
        <Route path="/equipment/add" element={<AddEquipmentPage />} />
        <Route path="/equipment/:id/edit" element={<EditEquipmentPage />} />
        <Route path="/equipment" element={<EquipmentPage />} />
        <Route path="/equipment/:id" element={<EquipmentDetailPage />} />
        <Route path="/equipment-documents" element={<EquipmentDocumentsPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/customers-opportunities" element={<CustomersOpportunitiesPage />} />
        <Route path="/customers/:id" element={<CustomerDetailPage />} />
        <Route path="/monthly" element={<MonthlyDetailPage />} />
        <Route path="/monthly/:id" element={<MonthlyDetailPage />} />
        <Route path="/contracts" element={<ContractsPage />} />
        <Route path="/partners" element={<PartnersPage />} />
        <Route path="/financial-withdrawals" element={<FinancialWithdrawalsPage />} />
        <Route path="/receivables" element={<ReceivablesPage />} />
        <Route path="/receivable-reminders" element={<ReceivablesRemindersPage />} />
        <Route path="/daily-trips" element={<DailyTripsPage />} />
        <Route path="/operating-expenses" element={<DriverEquipmentExpensesPage />} />
        <Route path="/expenses" element={<ExpensesPage />} />
        <Route path="/drivers" element={<DriversPage />} />
        <Route path="/operator-qualification" element={<OperatorQualificationPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/invoices" element={<InvoicesPage />} />
        <Route path="/work-invoice" element={<WorkInvoicePage />} />
        <Route path="/rental-invoice" element={<RentalInvoicePage />} />
        <Route path="/quotation" element={<QuotationPage />} />
        <Route path="/quotation-pro" element={<QuotationProPage />} />
        <Route path="/daily-calculator" element={<DailyCalculatorPage />} />
        <Route path="/calculator" element={<CalculatorPage />} />
        <Route path="/backup" element={<BackupPage />} />
        <Route path="/recycle-bin" element={<RecycleBinPage />} />
        <Route path="/storage-manager" element={<StorageManagerPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/about" element={<AboutPage />} />
      </Routes>
    </>
  );
}

export default App;
