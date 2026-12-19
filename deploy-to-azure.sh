#!/bin/bash

echo "🚀 Deploying LastMile AI to Azure"
echo "================================="

VM_IP="$1"
KEY_PATH="$2"

if [ -z "$VM_IP" ] || [ -z "$KEY_PATH" ]; then
    echo "Usage: ./deploy-to-azure.sh <VM_IP> <SSH_KEY_PATH>"
    echo "Example: ./deploy-to-azure.sh 20.1.2.3 ~/Downloads/lastmile-ai-key.pem"
    exit 1
fi

echo "📡 VM IP: $VM_IP"
echo "🔑 SSH Key: $KEY_PATH"

# Make key file secure
chmod 600 "$KEY_PATH"

# Copy setup script to VM
echo "📤 Uploading setup script..."
scp -i "$KEY_PATH" azure-setup.sh azureuser@$VM_IP:/home/azureuser/
ssh -i "$KEY_PATH" azureuser@$VM_IP "chmod +x /home/azureuser/azure-setup.sh"
ssh -i "$KEY_PATH" azureuser@$VM_IP "/home/azureuser/azure-setup.sh"

echo "📤 Uploading backend files..."
# Upload backend files
scp -i "$KEY_PATH" -r lastmile-backend/* azureuser@$VM_IP:/home/azureuser/lastmile-ai/backend/

echo "📤 Uploading frontend files..."  
# Upload frontend files
scp -i "$KEY_PATH" -r lastmile-frontend/src azureuser@$VM_IP:/home/azureuser/lastmile-ai/frontend/
scp -i "$KEY_PATH" -r lastmile-frontend/public azureuser@$VM_IP:/home/azureuser/lastmile-ai/frontend/
scp -i "$KEY_PATH" lastmile-frontend/index.html azureuser@$VM_IP:/home/azureuser/lastmile-ai/frontend/

echo "🚀 Starting deployment..."
ssh -i "$KEY_PATH" azureuser@$VM_IP << 'ENDSSH'
cd /home/azureuser/lastmile-ai/backend

# Activate Python environment
source venv/bin/activate

# Build the database from the department data
echo "🗄️  Building the database..."
python3 -m db.build

# Start backend in background
echo "🔧 Starting backend API..."
nohup python3 -m uvicorn main:app --host 0.0.0.0 --port 8000 > backend.log 2>&1 &

# Build and start frontend
cd ../frontend
echo "🎨 Building frontend..."
npm run build

echo "🌐 Starting frontend..."
nohup npm run preview > frontend.log 2>&1 &

echo ""
echo "✅ Deployment Complete!"
echo "🌐 Frontend: http://$(curl -s ifconfig.me):3000"
echo "🔗 Backend API: http://$(curl -s ifconfig.me):8000"
echo "📚 API Docs: http://$(curl -s ifconfig.me):8000/docs"
echo ""
echo "🔍 Check logs:"
echo "  Backend: tail -f /home/azureuser/lastmile-ai/backend/backend.log"
echo "  Frontend: tail -f /home/azureuser/lastmile-ai/frontend/frontend.log"
ENDSSH

echo ""
echo "🎉 LastMile AI deployed successfully on Azure!"
echo "🌍 Access your application at:"
echo "   Frontend: http://$VM_IP:3000"
echo "   Backend API: http://$VM_IP:8000" 
echo "   API Documentation: http://$VM_IP:8000/docs"