#!/bin/bash

echo "🚀 LastMile AI - Emergency Fix Deployment"
echo "========================================="

VM_IP="4.213.209.153"
SSH_KEY="$1"

if [ -z "$SSH_KEY" ]; then
    echo "❌ SSH Key path required!"
    echo "Usage: ./deploy-fixes.sh <PATH_TO_SSH_KEY>"
    echo "Example: ./deploy-fixes.sh ~/Downloads/lastmile-ai-key.pem"
    exit 1
fi

if [ ! -f "$SSH_KEY" ]; then
    echo "❌ SSH Key not found: $SSH_KEY"
    echo "Please ensure the key file exists at the specified path"
    exit 1
fi

echo "🌐 Target VM: $VM_IP"
echo "🔑 SSH Key: $SSH_KEY"

# Make SSH key secure
chmod 600 "$SSH_KEY"

echo "📤 Deploying fixes..."

# Update frontend API configuration
scp -i "$SSH_KEY" lastmile-frontend/src/services/api.js azureuser@$VM_IP:/opt/lastmile-ai/lastmile-frontend/src/services/
scp -i "$SSH_KEY" lastmile-frontend/src/pages/DeliveryPredictor.jsx azureuser@$VM_IP:/opt/lastmile-ai/lastmile-frontend/src/pages/
scp -i "$SSH_KEY" lastmile-frontend/src/pages/InventoryManagement.jsx azureuser@$VM_IP:/opt/lastmile-ai/lastmile-frontend/src/pages/

# Update backend with error handling
scp -i "$SSH_KEY" lastmile-backend/routers/deliveries.py azureuser@$VM_IP:/opt/lastmile-ai/lastmile-backend/routers/

echo "🔄 Restarting services..."

ssh -i "$SSH_KEY" azureuser@$VM_IP << 'ENDSSH'
# Restart backend
sudo systemctl restart lastmile-backend

# Rebuild and restart frontend
cd /opt/lastmile-ai/lastmile-frontend
npm run build
sudo systemctl restart lastmile-frontend

# Wait and check status
sleep 5
echo "✅ Backend Status:"
sudo systemctl status lastmile-backend --no-pager -l | head -10

echo "✅ Frontend Status:"  
sudo systemctl status lastmile-frontend --no-pager -l | head -10

# Test endpoints
echo "🧪 Testing endpoints..."
curl -s http://localhost:8000/api/health | head -100
echo ""
curl -s http://localhost:3000 | head -5
ENDSSH

echo ""
echo "🎉 FIXES DEPLOYED!"
echo "=================="
echo "🌐 Application: http://$VM_IP"
echo "🔗 API Health: http://$VM_IP:8000/api/health"
echo "📊 API Docs: http://$VM_IP:8000/docs"
echo ""
echo "🔍 Test the fixes:"
echo "  1. Visit the AI Delivery Predictor page"
echo "  2. Try demand forecasting with 'THR Children' supply type"
echo "  3. Both should now work properly"