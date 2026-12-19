#!/bin/bash

echo "🧪 LastMile AI - Fix Verification"
echo "================================="

VM_IP="4.213.209.153"

echo "Testing endpoints..."

echo ""
echo "1️⃣ Testing API Health:"
curl -s "http://$VM_IP:8000/api/health" | python3 -m json.tool 2>/dev/null || echo "❌ Backend API not responding"

echo ""
echo "2️⃣ Testing Delivery Prediction API:"
curl -X POST -s "http://$VM_IP:8000/api/deliveries/predict" \
  -H "Content-Type: application/json" \
  -d '{
    "district": "Visakhapatnam",
    "supply_type": "THR_Children", 
    "vehicle_type": "Two_Wheeler",
    "terrain_type": "Tribal_Forest",
    "weather_condition": "Cyclone_Alert",
    "distance_km": 150,
    "num_anganwadi_centers": 8,
    "planned_quantity_kg": 600,
    "road_quality_score": 2.0,
    "connectivity_score": 4.0
  }' | python3 -c "
import json, sys
try:
    data = json.load(sys.stdin)
    if 'delay_risk_score' in data:
        print(f'✅ Prediction successful! Risk: {data[\"delay_risk_score\"]} ({data[\"delay_risk_level\"]})')
        print(f'   Status: {data[\"predicted_delivery_status\"]}')
        print(f'   Confidence: {data[\"confidence\"]*100:.1f}%')
    else:
        print('❌ Prediction failed:', data.get('detail', 'Unknown error'))
except:
    print('❌ Invalid JSON response or connection error')
"

echo ""
echo "3️⃣ Testing Demand Forecast API:"
curl -s "http://$VM_IP:8000/api/inventory/demand-forecast/Guntur/THR_Children/6" | python3 -c "
import json, sys
try:
    data = json.load(sys.stdin)
    if 'predicted_demand_kg' in data:
        print(f'✅ Forecast successful! Demand: {data[\"predicted_demand_kg\"]} kg')
        print(f'   District: {data[\"district\"]}, Supply: {data[\"supply_type\"]}')
        print(f'   Month: {data[\"forecast_month\"]}')
    else:
        print('❌ Forecast failed:', data.get('error', 'Unknown error'))
except:
    print('❌ Invalid JSON response or connection error')
"

echo ""
echo "4️⃣ Testing Frontend (checking if it loads):"
if curl -s "http://$VM_IP" | grep -q "LastMile AI"; then
    echo "✅ Frontend is loading properly"
else
    echo "❌ Frontend not responding or title missing"
fi

echo ""
echo "🌐 Manual Testing URLs:"
echo "   Application: http://$VM_IP"
echo "   API Docs: http://$VM_IP:8000/docs" 
echo "   Backend Health: http://$VM_IP:8000/api/health"
echo ""
echo "📋 Test Checklist:"
echo "   [ ] Visit AI Delivery Predictor - should work without 'backend connection' error"
echo "   [ ] Try Demand Forecast with 'THR Children' - should work without 'Supply type not found' error"
echo "   [ ] Check that all 6 test cases from testing guide now pass"