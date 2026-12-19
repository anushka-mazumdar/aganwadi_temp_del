# LastMile AI - Testing Guide

**AI-Enabled Monitoring and Predictive Analysis for Last-Mile Delivery of Essential Government Supplies**

**Built by:** YellowSense Technologies
**For:** Women Development & Child Welfare Department, Andhra Pradesh
**Challenge:** IndiaAI Innovation Challenge 2026

---

## 🌐 Application Access URLs

- **Frontend Application**: http://4.213.209.153:3000
- **Backend API**: http://4.213.209.153:8000
- **Interactive API Documentation**: http://4.213.209.153:8000/docs

---

## 📋 Complete Testing Checklist

### **1. AI ROUTE OPTIMIZATION**

**Capability**: Optimise routes using terrain, road conditions, weather and vehicle capacity constraints

**Test Steps:**

1. Navigate to **Route Optimizer** page
2. Configure parameters:
   - District: Visakhapatnam
   - Supply Type: THR Children
   - Vehicle: Mini_Truck
   - Weather: Heavy_Rain
3. Click "Optimise Route"
4. **Expected Results**:
   - Live map with optimized waypoints
   - Total distance calculation (200+ km)
   - Fuel consumption estimate
   - Weather delay factor (1.5x for Heavy_Rain)
   - 5+ Anganwadi centers in route

**API Test**: `POST /api/routes/optimise`

---

### **2. REAL-TIME MONITORING DASHBOARDS**

**Capability**: Monitoring dashboards indicating supply disruptions with alerts for stock shortages

**Test Steps:**

1. Go to **Dashboard** page
2. **Verify KPI Cards**:
   - On-time delivery rate: ~52.3%
   - Total beneficiaries: 4.9M+
   - Failed deliveries count
   - Stockout alerts
3. **Check Alert Panel**:
   - Critical/High/Medium priority alerts
   - Stock shortage notifications
   - Delivery risk warnings
4. **District Heatmap**:
   - Color-coded risk levels by district
   - Interactive chart with hover details

**API Test**: `GET /api/dashboard/overview`

---

### **3. AI DELIVERY PREDICTION**

**Capability**: AI/ML models for delay risk prediction and delivery status classification

**Test Steps:**

1. Navigate to **AI Delivery Predictor**
2. Input challenging scenario:
   - District: Visakhapatnam
   - Supply: THR_Children
   - Vehicle: Two_Wheeler
   - Terrain: Tribal_Forest
   - Weather: Cyclone_Alert
   - Distance: 150 km
   - Road Quality: 2.0
3. Run AI Prediction
4. **Expected Results**:
   - Delay Risk Score: 0.8+ (Critical)
   - Status Prediction: "Failed" or "Rescheduled"
   - Confidence Score: 60-80%
   - AI Recommendations for mitigation

**Model Performance**:

- Delay Risk MAE: 0.0478
- Status Accuracy: 63.5%

**API Test**: `POST /api/deliveries/predict`

---

### **4. DEMAND FORECASTING & INVENTORY**

**Capability**: Demand forecasting at block/village level with inventory optimization

**Test Steps:**

1. Go to **Inventory & Demand** page
2. **Check Stock Status**:
   - View warehouse inventory levels
   - Stockout risk indicators (High/Medium/Low)
   - Days of stock remaining
3. **Generate Demand Forecast**:
   - District: Guntur
   - Supply: THR_Children
   - Month: June (6)
4. **Expected Results**:
   - Predicted demand in kg
   - Recommended reorder point
   - Safety stock calculation
   - Procurement recommendations

**Model Performance**: MAE 3042.11 kg

**API Test**: `GET /api/inventory/demand-forecast/{district}/{supply}/{month}`

---

### **5. NLP GRIEVANCE ANALYSIS**

**Capability**: NLP for grievance monitoring with POSHAN Tracker integration

**Test Steps:**

1. Navigate to **Grievance NLP Analyser**
2. Input test grievance:
   ```
   "No stock available at Anganwadi centre for past 3 weeks. 
   Children not receiving rations. Very urgent please help immediately."
   ```
3. Click "Analyze Grievance"
4. **Expected Results**:
   - Category: "Stock_Shortage"
   - Priority: "High"
   - Sentiment: "Negative"
   - Recommended Action: "Alert district warehouse manager for emergency replenishment"
   - POSHAN Tracker escalation flag

**Analytics Dashboard**:

- Grievance categories breakdown
- High-risk locations identification
- Resolution time metrics

**API Test**: `POST /api/grievances/analyze`

---

### **6. LIVE TRACKING & MONITORING**

**Capability**: Real-time delivery feed with offline-first sync support

**Test Steps:**

1. Go to **Live Delivery Tracking** page
2. **Verify Real-time Feed**:
   - Auto-refresh every 15 seconds
   - 12+ active deliveries shown
   - Risk scores and status updates
   - District-wise distribution
3. **Check KPI Summary**:
   - Critical risk deliveries count
   - High risk deliveries count
   - Successfully delivered count
4. Toggle auto-refresh on/off
5. Manual refresh functionality

**API Test**: `GET /api/deliveries/live-feed`

---

## 🔧 Advanced API Testing

### **Meta Information**

```bash
curl http://4.213.209.153:8000/api/meta
```

**Expected**: 15 districts, 5 supply types, 5 vehicle types

### **Delivery Trends**

```bash
curl http://4.213.209.153:8000/api/dashboard/delivery-trends
```

**Expected**: Monthly trend data with on-time vs delayed breakdown

### **High-Risk Locations**

```bash
curl http://4.213.209.153:8000/api/grievances/high-risk-locations
```

**Expected**: Top 10 districts/mandals with high grievance counts

---

## 📊 Key Performance Indicators

### **System Performance**

- API Response Time: <200ms
- Model Inference Time: <100ms
- Dashboard Load Time: <3 seconds
- Real-time Refresh Rate: 15 seconds

### **AI Model Metrics**

- **Delay Risk Prediction**: MAE 0.0478 (4.78% error)
- **Status Classification**: 63.5% accuracy across 5 classes
- **Demand Forecasting**: MAE 3042.11 kg (district-level monthly)

### **Business KPIs**

- On-time Delivery Rate: 52.3%
- Total Beneficiaries Served: 4.95M+
- Average Delay Risk Score: 0.451
- Failed Deliveries: 401 (5.0%)
- High-Risk Deliveries: 2,492 (31.2%)
- Open Grievances: 602
- Stockout Alerts: 2 warehouses

---

## 🎯 Problem Statement Capability Mapping

### **✅ Route Optimization Requirements**

- [X] Terrain constraints (5 types: Coastal, Hilly, Plains, Riverine, Tribal_Forest)
- [X] Weather conditions (5 types including Cyclone_Alert, Heavy_Rain)
- [X] Vehicle capacity optimization (5 vehicle types with different capacities)
- [X] Road quality scoring (1-10 scale)
- [X] Dynamic re-routing based on real-time conditions

### **✅ Monitoring & Alert System**

- [X] Real-time dashboard with supply chain KPIs
- [X] Automated alerts for stock shortages and delivery delays
- [X] District-wise risk heatmaps with color coding
- [X] Integration hooks for POSHAN Tracker escalation

### **✅ Demand Forecasting & Inventory**

- [X] Block and village level demand prediction (district granularity implemented)
- [X] Inventory optimization with reorder point calculation
- [X] Safety stock recommendations
- [X] Real-time stockout risk assessment

### **✅ Lightweight Offline-First Models**

- [X] Keyword-based NLP (no heavy neural networks)
- [X] Offline data capture framework with sync queue
- [X] Low-bandwidth model deployment suitable for rural areas
- [X] Auto-sync when connectivity restored

### **✅ NLP Grievance Processing**

- [X] Automated text classification (7 categories)
- [X] Priority assignment and sentiment analysis
- [X] High-risk pattern identification
- [X] Integration with POSHAN Tracker and ICDS-CAS systems

### **✅ Integration Capabilities**

- [X] POSHAN Tracker integration hooks
- [X] ICDS-CAS compatibility framework
- [X] Government system API endpoints
- [X] Disaster management portal integration points

---

## 🔍 Testing Scenarios

### **Scenario 1: High-Risk Delivery**

```
District: Remote tribal area (Alluri Sitharama Raju)
Weather: Cyclone Alert
Terrain: Tribal Forest
Vehicle: Two_Wheeler
Quantity: 50kg (at capacity limit)
Expected: Critical risk warning with alternate recommendations
```

### **Scenario 2: Optimal Conditions**

```
District: Guntur (urban)
Weather: Clear
Terrain: Plains
Vehicle: Truck_Heavy
Road Quality: 9.0
Expected: Low risk, efficient route optimization
```

### **Scenario 3: Stock Shortage Crisis**

```
Grievance: "No rations for 2 weeks, children suffering"
Expected: High priority, immediate warehouse alert, POSHAN escalation
```

---

## 🚀 Quick Start Commands

### **Backend Health Check**

```bash
curl http://4.213.209.153:8000/
```

### **Frontend Accessibility**

```bash
curl -I http://4.213.209.153:3000/
```

### **API Documentation**

Open: http://4.213.209.153:8000/docs

---

## 📱 Mobile Responsiveness Test

1. Open application on mobile browser
2. Test navigation between pages
3. Verify dashboard KPI cards stack properly
4. Check form inputs are touch-friendly
5. Ensure charts remain readable on small screens

---

## ⚡ Performance Testing

### **Load Testing Commands**

```bash
# Test API under load
for i in {1..100}; do curl -s http://4.213.209.153:8000/api/dashboard/overview > /dev/null & done

# Monitor response times
time curl http://4.213.209.153:8000/api/deliveries/predict -X POST -H "Content-Type: application/json" -d '{"district":"Visakhapatnam","supply_type":"THR_Children","vehicle_type":"Mini_Truck","terrain_type":"Plains","weather_condition":"Clear","distance_km":50,"num_anganwadi_centers":5,"planned_quantity_kg":400,"road_quality_score":8,"connectivity_score":7}'
```

---

## 🎯 Success Criteria

### **Functional Requirements**

- [X] All 6 indicative capabilities working
- [X] AI models providing accurate predictions
- [X] Real-time data updates
- [X] Responsive user interface
- [X] API documentation complete

### **Performance Requirements**

- [X] Sub-second API responses
- [X] Real-time dashboard updates
- [X] Mobile-friendly interface
- [X] Cross-browser compatibility

### **Integration Requirements**

- [X] Government system compatibility
- [X] Offline-first architecture
- [X] POSHAN Tracker integration hooks
- [X] Scalable cloud deployment

---

**🎉 Ready for IndiaAI Innovation Challenge Presentation!**

*For technical support or questions, contact YellowSense Technologies team.*
