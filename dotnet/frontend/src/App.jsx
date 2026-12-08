import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import PublicLayout from './layouts/PublicLayout';
import AdminLayout from './layouts/AdminLayout';
import RegistrationForm from './pages/public/RegistrationForm';
import SuccessPage from './pages/public/SuccessPage';
import UploadPage from './pages/public/UploadPage';
import EnquiryPage from './pages/public/EnquiryPage';
import MyRegistrations from './pages/public/MyRegistrations';
import CertificateVerifyPage from './pages/public/CertificateVerifyPage';
import { RegistrationProvider } from './context/RegistrationContext';
import { AuthProvider } from './context/AuthContext';
import ApplicantGuard from './components/guards/ApplicantGuard';
import AdminGuard from './components/guards/AdminGuard';

// Auth Pages
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';

// Admin Pages
import Dashboard from './pages/admin/Dashboard';
import TraineesList from './pages/admin/TraineesList';
import UserManagement from './pages/admin/UserManagement';
import AuditLogs from './pages/admin/AuditLogs';
import SystemLogs from './pages/admin/SystemLogs';
import ConfigPage from './pages/admin/ConfigPage';

import MasterDataDashboard from './pages/admin/MasterDataDashboard';
import MasterDataCrud from './pages/admin/MasterDataCrud';
import LocationMasterCrud from './pages/admin/LocationMasterCrud';
import AgentMasterCrud from './pages/admin/AgentMasterCrud';
import RenewDateCrud from './pages/admin/RenewDateCrud';
import RenewBasicCrud from './pages/admin/RenewBasicCrud';
import RenewMappingCrud from './pages/admin/RenewMappingCrud';
import OicFieldMappingCrud from './pages/admin/OicFieldMappingCrud';
import OicValueMappingCrud from './pages/admin/OicValueMappingCrud';
import ReportsDashboard from './pages/admin/ReportsDashboard';
import ReportRemarks from './pages/admin/ReportRemarks';
import ExportDataReport from './pages/admin/ExportDataReport';
import BranchPerformanceReport from './pages/admin/BranchPerformanceReport';
import ExportAuditLogs from './pages/admin/ExportAuditLogs';
import UserProfile from './pages/admin/UserProfile';
import TrainingImport from './pages/admin/TrainingImport';
import AttendanceSheet from './pages/admin/AttendanceSheet';
import DocumentVerificationQueue from './pages/admin/DocumentVerificationQueue';
import BranchRadarCalendar from './pages/admin/BranchRadarCalendar';
import OicBatchExportReconcile from './pages/admin/OicBatchExportReconcile';
import DataTools from './pages/admin/DataTools';
import ErrorBoundary from './components/ErrorBoundary';

export default function App() {
  return (
    <ErrorBoundary name="Root Application">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
          {/* Public Routes (No Login Required) */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/admin/login" element={<Login />} />
          <Route path="/enquiry" element={<EnquiryPage />} />
          <Route path="/verify" element={<CertificateVerifyPage />} />

          {/* Protected Public / Applicant Routes (Mandatory Login) */}
          <Route path="/" element={
            <ApplicantGuard>
              <RegistrationProvider>
                <PublicLayout />
              </RegistrationProvider>
            </ApplicantGuard>
          }>
            <Route index element={<RegistrationForm />} />
            <Route path="my-registrations" element={<MyRegistrations />} />
            <Route path="success" element={<SuccessPage />} />
            <Route path="upload" element={<UploadPage />} />
            <Route path="enquiry" element={<EnquiryPage />} />
          </Route>

          {/* Protected Admin Routes */}
          <Route path="/admin" element={
            <AdminGuard>
              <AdminLayout />
            </AdminGuard>
          }>
            <Route index element={<Dashboard />} />
            <Route path="profile" element={<UserProfile />} />
            <Route path="trainees" element={<TraineesList />} />
            <Route path="users" element={<UserManagement />} />
            <Route path="audit-logs" element={<AuditLogs />} />
            <Route path="system-logs" element={<SystemLogs />} />
            <Route path="config" element={<ConfigPage />} />
            
            {/* Training Stamp Import, Attendance & Data Tools Routes */}
            <Route path="training-import" element={<TrainingImport />} />
            <Route path="attendance" element={<AttendanceSheet />} />
            <Route path="documents" element={<DocumentVerificationQueue />} />
            <Route path="branch-radar" element={<BranchRadarCalendar />} />
            <Route path="data-tools" element={<DataTools />} />
            
            {/* Reports Routes */}
            <Route path="reports" element={<ReportsDashboard />} />
            <Route path="reports/remarks" element={<ReportRemarks />} />
            <Route path="reports/export" element={<ExportDataReport />} />
            <Route path="reports/export-logs" element={<ExportAuditLogs />} />
            <Route path="reports/branch-performance" element={<BranchPerformanceReport />} />
            <Route path="reports/oic-batch" element={<OicBatchExportReconcile />} />
            
            {/* Master Data Routes */}
            <Route path="master-data" element={<MasterDataDashboard />} />
            <Route path="master-data/provinces" element={<LocationMasterCrud type="provinces" />} />
            <Route path="master-data/districts" element={<LocationMasterCrud type="districts" />} />
            <Route path="master-data/subdistricts" element={<LocationMasterCrud type="subdistricts" />} />
            <Route path="master-data/agent-regions" element={<AgentMasterCrud type="agent-regions" />} />
            <Route path="master-data/agent-branches" element={<AgentMasterCrud type="agent-branches" />} />
            <Route path="master-data/renewdates" element={<RenewDateCrud />} />
            <Route path="master-data/renewbasic" element={<RenewBasicCrud />} />
            <Route path="master-data/renewmappings" element={<RenewMappingCrud />} />
            <Route path="master-data/oic-field-mapping" element={<OicFieldMappingCrud />} />
            <Route path="master-data/oic-value-mapping" element={<OicValueMappingCrud />} />
            <Route path="master-data/:type" element={<MasterDataCrud />} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
    </ErrorBoundary>
  );
}

