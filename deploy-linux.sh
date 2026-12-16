#!/usr/bin/env bash
# ==============================================================
# VYNITY LINUX HOME SERVER DEPLOYMENT SCRIPT (PORT 80)
# ==============================================================
set -e

echo "=== Deploying Vynity to Linux Server (Port 80) ==="

# 1. Check Node.js version
if ! command -v node >/dev/null 2>&1; then
    echo "Node.js not found. Installing Node.js 20..."
    if command -v apt-get >/dev/null 2>&1; then
        curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
        sudo apt-get install -y nodejs
    elif command -v dnf >/dev/null 2>&1; then
        sudo dnf install -y nodejs
    elif command -v pacman >/dev/null 2>&1; then
        sudo pacman -Sy --noconfirm nodejs npm
    fi
fi

NODE_VER=$(node -v)
echo "Found Node.js: $NODE_VER"

# 2. Install dependencies
echo "Installing dependencies..."
npm install

# 3. Build optimized production web assets
echo "Building Vynity client..."
npm run build

# 4. Open Linux firewall for Port 80 & Port 3000
echo "Configuring firewall for HTTP port 80..."
if command -v ufw >/dev/null 2>&1; then
    sudo ufw allow 80/tcp || true
    sudo ufw allow 3000/tcp || true
elif command -v firewall-cmd >/dev/null 2>&1; then
    sudo firewall-cmd --add-port=80/tcp --permanent || true
    sudo firewall-cmd --add-port=3000/tcp --permanent || true
    sudo firewall-cmd --reload || true
fi

# 5. Allow Node to bind to Port 80 without needing root
NODE_BIN=$(which node)
if [ -n "$NODE_BIN" ]; then
    echo "Granting node network binding permissions for port 80..."
    sudo setcap 'cap_net_bind_service=+ep' "$NODE_BIN" || true
fi

# 6. Display IP and instructions
LOCAL_IP=$(hostname -I | awk '{print $1}')
echo ""
echo "======================================================"
echo "  Vynity Deployment Ready!"
echo "  Stream URL (No port number needed!):"
echo "  http://${LOCAL_IP}"
echo ""
echo "  To start now:"
echo "    sudo npm run dev -- --host 0.0.0.0 --port 80"
echo ""
echo "  To run 24/7 in background with PM2:"
echo "    sudo npm install -g pm2"
echo "    sudo pm2 start 'npm run dev -- --host 0.0.0.0 --port 80' --name vynity"
echo "    sudo pm2 save && sudo pm2 startup"
echo "======================================================"
