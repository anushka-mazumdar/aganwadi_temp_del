#!/bin/bash

echo "🚀 LastMile AI - Azure Deployment Script"
echo "========================================"

# Create directory structure
mkdir -p /home/azureuser/lastmile-ai/{backend,frontend}
cd /home/azureuser/lastmile-ai

echo "📁 Directory structure created"

# Backend setup
cd backend
mkdir -p {routers,models,data}

# Create requirements.txt
cat > requirements.txt << 'EOF'
fastapi
uvicorn[standard]
pandas
numpy
scikit-learn
python-multipart
httpx
EOF

echo "📦 Backend requirements.txt created"

# Install Python dependencies
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

echo "✅ Python dependencies installed"

# Frontend setup
cd ../frontend
npm init -y
npm install react react-dom @vitejs/plugin-react vite
npm install react-router-dom axios recharts leaflet react-leaflet lucide-react

echo "✅ Frontend dependencies installed"

# Create basic Vite config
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
  }
})
EOF

echo "📦 Vite config created"

# Create package.json scripts
cat > package.json << 'EOF'
{
  "name": "lastmile-frontend",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite --host 0.0.0.0",
    "build": "vite build",
    "preview": "vite preview --host 0.0.0.0"
  },
  "dependencies": {
    "react": "^18.0.0",
    "react-dom": "^18.0.0",
    "react-router-dom": "^6.0.0",
    "axios": "^1.0.0",
    "recharts": "^2.0.0",
    "leaflet": "^1.9.0",
    "react-leaflet": "^4.0.0",
    "lucide-react": "^0.400.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.0.0",
    "vite": "^5.0.0"
  }
}
EOF

npm install

echo "🎯 Basic setup complete!"
echo ""
echo "Next steps:"
echo "1. Upload your source files using scp"
echo "2. Run the application deployment script"
echo ""
echo "Your VM IP: $(curl -s ifconfig.me)"