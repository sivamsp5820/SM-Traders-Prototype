# SM Traders ERP & POS (Web App — React + Express + PostgreSQL)

Complete web-based ERP, POS, Inventory, Manufacturing, Dispatch, and Double-Entry Accounting system for **SM Traders** (Virudhunagar, Tamil Nadu).

## Stack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Recharts, Lucide
- **Backend:** Node.js, Express 4, `tsx`
- **Database:** PostgreSQL (`pg`) with transactional `AsyncLocalStorage` pool management
- **Printing:** A5 GST Tax Invoice & A5 Cash Bill with offline UPI QR (`qrcode`), English + Tamil Unicode

---

## Deploy on AWS EC2 / Hostinger VPS (Ubuntu 22.04 / 24.04)

### Option A: Native Node 22 + PostgreSQL + PM2 + Nginx (Recommended)

1. **Install Node 22, PostgreSQL, Nginx & PM2:**
   ```bash
   sudo apt update && sudo apt install -y curl git nginx postgresql postgresql-contrib
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo npm install -g pm2
   ```

2. **Create PostgreSQL Database & User:**
   ```bash
   sudo -u postgres psql -c "CREATE USER smtraders WITH PASSWORD 'STRONG_PASSWORD';"
   sudo -u postgres psql -c "CREATE DATABASE sm_traders_erp OWNER smtraders;"
   ```

3. **Clone, Configure `.env`, & Build:**
   ```bash
   git clone <your-repo-url> /var/www/sm-traders-erp
   cd /var/www/sm-traders-erp
   cp .env.example .env
   # Edit .env with your DATABASE_URL
   npm install
   npm run build
   ```

4. **Start with PM2 (auto-creates all 49 PostgreSQL tables & seeds on first boot):**
   ```bash
   pm2 start ecosystem.config.cjs
   pm2 save
   pm2 startup
   ```

5. **Configure Nginx & Free SSL (Certbot):**
   ```bash
   sudo cp nginx.conf.example /etc/nginx/sites-available/sm-traders-erp
   # Replace your-domain.com in /etc/nginx/sites-available/sm-traders-erp
   sudo ln -s /etc/nginx/sites-available/sm-traders-erp /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d your-domain.com
   ```

### Option B: Docker Compose (Single Command)

```bash
docker compose up -d --build
```
App runs on port `3000` backed by persistent `postgres:16-alpine` volume `pgdata`.
