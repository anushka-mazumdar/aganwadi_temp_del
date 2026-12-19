import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import Landing from './pages/Landing'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import DelayPrediction from './pages/DelayPrediction'
import SupplyStatus from './pages/SupplyStatus'
import OfficialLogin from './pages/OfficialLogin'
import DataRequest from './pages/DataRequest'
import RouteOptimizer from './pages/RouteOptimizer'
import InventoryManagement from './pages/InventoryManagement'
import GrievanceAnalyzer from './pages/GrievanceAnalyzer'
import LiveTracking from './pages/LiveTracking'
import SupplierRiskManagement from './pages/SupplierRiskManagement'
import BeneficiaryDistribution from './pages/BeneficiaryDistribution'
import AlertCenter from './pages/AlertCenter'
import IntegrationDashboard from './pages/IntegrationDashboard'
import DemandForecast from './pages/DemandForecast'
import SupplyOptimization from './pages/SupplyOptimization'
import AWCDirectory from './pages/AWCDirectory'
import ReceiptConfirmation from './pages/ReceiptConfirmation'
import NutritionImpact from './pages/NutritionImpact'
import PayOnProof from './pages/PayOnProof'
import Reachability from './pages/Reachability'
import StorageFit from './pages/StorageFit'
import LocationCheck from './pages/LocationCheck'
import WeeklyBrief from './pages/WeeklyBrief'
import DataManager from './pages/DataManager'
import AwwApp from './pages/AwwApp'
import DriverHandshake from './pages/DriverHandshake'
import PilotCentres from './pages/PilotCentres'
import MonthlyReport from './pages/MonthlyReport'
import FamilyConfirm from './pages/FamilyConfirm'

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/dashboard" element={<Layout><Dashboard /></Layout>} />
        <Route path="/supply" element={<Layout><SupplyStatus /></Layout>} />
        <Route path="/login" element={<Layout><OfficialLogin /></Layout>} />
        <Route path="/data-request" element={<Layout><DataRequest /></Layout>} />
        <Route path="/receipts" element={<Layout><ReceiptConfirmation /></Layout>} />
        <Route path="/impact" element={<Layout><NutritionImpact /></Layout>} />
        <Route path="/pay-on-proof" element={<Layout><PayOnProof /></Layout>} />
        <Route path="/reachability" element={<Layout><Reachability /></Layout>} />
        <Route path="/storage-fit" element={<Layout><StorageFit /></Layout>} />
        <Route path="/location-check" element={<Layout><LocationCheck /></Layout>} />
        <Route path="/weekly-brief" element={<Layout><WeeklyBrief /></Layout>} />
        <Route path="/data" element={<Layout><DataManager /></Layout>} />
        <Route path="/pilot" element={<Layout><PilotCentres /></Layout>} />
        <Route path="/aww" element={<AwwApp />} />
        <Route path="/driver" element={<DriverHandshake />} />
        <Route path="/report/:awcId" element={<MonthlyReport />} />
        <Route path="/family" element={<FamilyConfirm />} />
        <Route path="/awc-directory" element={<Layout><AWCDirectory /></Layout>} />
        <Route path="/forecast" element={<Layout><DemandForecast /></Layout>} />
        <Route path="/optimization" element={<Layout><SupplyOptimization /></Layout>} />
        <Route path="/integration" element={<Layout><IntegrationDashboard /></Layout>} />
        <Route path="/alerts" element={<Layout><AlertCenter /></Layout>} />
        <Route path="/tracking" element={<Layout><LiveTracking /></Layout>} />
        <Route path="/predict" element={<Layout><DelayPrediction /></Layout>} />
        <Route path="/routes" element={<Layout><RouteOptimizer /></Layout>} />
        <Route path="/inventory" element={<Layout><InventoryManagement /></Layout>} />
        <Route path="/distribution" element={<Layout><BeneficiaryDistribution /></Layout>} />
        <Route path="/suppliers" element={<Layout><SupplierRiskManagement /></Layout>} />
        <Route path="/grievances" element={<Layout><GrievanceAnalyzer /></Layout>} />
      </Routes>
    </Router>
  )
}

export default App
