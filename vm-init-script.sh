#!/bin/bash

# Ubuntu 24.04 LTS Optimization Script for LastMile AI
echo "🚀 Initializing LastMile AI VM..."

# Update system
apt update && apt upgrade -y

# Install essential packages
apt install -y curl wget git htop nginx certbot python3-certbot-nginx

# Install Node.js 20 LTS (latest stable)
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs

# Install Python 3.12 and packages
apt install -y python3 python3-pip python3-venv python3-dev build-essential

# Install system dependencies for ML libraries
apt install -y libgomp1 libomp-dev

# Optimize system for performance
echo 'vm.swappiness=10' >> /etc/sysctl.conf
echo 'net.core.rmem_max = 16777216' >> /etc/sysctl.conf
echo 'net.core.wmem_max = 16777216' >> /etc/sysctl.conf

# Create application directory
mkdir -p /opt/lastmile-ai
chown azureuser:azureuser /opt/lastmile-ai

# Enable automatic security updates
apt install -y unattended-upgrades
echo 'Unattended-Upgrade::Automatic-Reboot "false";' >> /etc/apt/apt.conf.d/50unattended-upgrades

echo "✅ VM optimization complete!"