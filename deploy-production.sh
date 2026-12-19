#!/bin/bash

echo "🚀 LastMile AI - Production Deployment Script"
echo "=============================================="

VM_IP="$1" 
SSH_KEY="$2"

if [ -z "$VM_IP" ] || [ -z "$SSH_KEY" ]; then
    echo "❌ Missing parameters!"
    echo "Usage: ./deploy-production.sh <VM_IP> <SSH_KEY_PATH>"
    echo "Example: ./deploy-production.sh 20.1.2.3 ~/Downloads/lastmile-ai-key.pem"
    exit 1
fi

echo "🌐 Target VM: $VM_IP"
echo "🔑 SSH Key: $SSH_KEY"

# Make SSH key secure
chmod 600 "$SSH_KEY"

echo "📤 Uploading application files..."

# Create deployment package
tar -czf lastmile-ai-package.tar.gz \
    lastmile-backend/ \
    lastmile-frontend/src/ \
    lastmile-frontend/public/ \
    lastmile-frontend/index.html \
    lastmile-frontend/package.json \
    vm-init-script.sh

# Upload package
scp -i "$SSH_KEY" lastmile-ai-package.tar.gz azureuser@$VM_IP:/home/azureuser/

echo "🚀 Deploying to Azure VM..."

ssh -i "$SSH_KEY" azureuser@$VM_IP << 'ENDSSH'
set -e

echo "📦 Extracting deployment package..."
cd /home/azureuser
tar -xzf lastmile-ai-package.tar.gz
sudo mv lastmile-backend lastmile-frontend /opt/lastmile-ai/
sudo chown -R azureuser:azureuser /opt/lastmile-ai/

echo "🐍 Setting up Python environment..."
cd /opt/lastmile-ai/lastmile-backend
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

echo "🗄️  Building the database from the department data..."
python3 -m db.build

echo "🔧 Creating systemd service for backend..."
sudo tee /etc/systemd/system/lastmile-backend.service > /dev/null << 'EOF'
[Unit]
Description=LastMile AI Backend API
After=network.target

[Service]
Type=simple
User=azureuser
WorkingDirectory=/opt/lastmile-ai/lastmile-backend
Environment=PATH=/opt/lastmile-ai/lastmile-backend/venv/bin
ExecStart=/opt/lastmile-ai/lastmile-backend/venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

echo "🎨 Setting up frontend..."
cd /opt/lastmile-ai/lastmile-frontend

# Create Vite config
cat > vite.config.js << 'EOF'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173
  },
  preview: {
    host: '0.0.0.0', 
    port: 3000
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: true
  }
})
EOF

npm install
npm run build

echo "🌐 Creating systemd service for frontend..."
sudo tee /etc/systemd/system/lastmile-frontend.service > /dev/null << 'EOF'
[Unit]
Description=LastMile AI Frontend
After=network.target

[Service]
Type=simple
User=azureuser
WorkingDirectory=/opt/lastmile-ai/lastmile-frontend
ExecStart=/usr/bin/npm run preview
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

echo "🔧 Configuring Nginx reverse proxy..."
sudo tee /etc/nginx/sites-available/lastmile-ai > /dev/null << 'EOF'
server {
    listen 80;
    server_name _;

    # Frontend
    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }

    # Backend API
    location /api {
        proxy_pass http://localhost:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # API Documentation
    location /docs {
        proxy_pass http://localhost:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/lastmile-ai /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t

echo "🚀 Starting all services..."
sudo systemctl daemon-reload
sudo systemctl enable lastmile-backend lastmile-frontend nginx
sudo systemctl start lastmile-backend
sleep 5
sudo systemctl start lastmile-frontend  
sleep 3
sudo systemctl restart nginx

echo "✅ Checking service status..."
sudo systemctl status lastmile-backend --no-pager -l
sudo systemctl status lastmile-frontend --no-pager -l
sudo systemctl status nginx --no-pager -l

PUBLIC_IP=$(curl -s ifconfig.me)
echo ""
echo "🎉 DEPLOYMENT SUCCESSFUL!"
echo "========================="
echo "🌐 Application: http://$PUBLIC_IP"
echo "🔗 API Docs: http://$PUBLIC_IP/docs" 
echo "📊 Direct Backend: http://$PUBLIC_IP:8000"
echo "🎨 Direct Frontend: http://$PUBLIC_IP:3000"
echo ""
echo "🔍 Monitor logs:"
echo "  sudo journalctl -u lastmile-backend -f"
echo "  sudo journalctl -u lastmile-frontend -f"
echo "  sudo tail -f /var/log/nginx/access.log"
ENDSSH

echo ""
echo "🏆 LastMile AI is now live on Azure!"
echo "🌍 Visit: http://$VM_IP"

# Cleanup
rm -f lastmile-ai-package.tar.gz