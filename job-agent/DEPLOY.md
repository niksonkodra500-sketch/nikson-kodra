# Deploy to a public URL (works on any device, forever)

I can't host a public server from this sandbox. Deploy the folder to a free host in ~2 minutes:

## Option A — Render.com (free, easiest, no Docker needed)

1. Create a free account at https://render.com
2. New → Web Service → connect your GitHub repo (or upload the folder)
3. Render auto-detects `render.yaml`. Click Create.
4. You get a permanent URL like `https://job-agent.onrender.com`
   - Note: free tier sleeps after 15 min idle; first request wakes it (~30s). Upgrade to $7/mo for always-on.

## Option B — Fly.io (free tier, always-on, better for "forever")

1. Install flyctl: https://fly.io/docs/hands-on/install-flyctl/
2. `cd job-agent && fly launch --no-deploy` (accept defaults)
3. `fly deploy`
4. `fly scale count 1` (keeps it running)
5. URL: `https://job-agent.fly.dev`

## Option C — Railway.app

1. https://railway.app → New Project → Deploy from GitHub repo
2. Railway auto-detects Dockerfile. Domain auto-generated.
3. Free $5 credit/month; set a spending cap.

## Option 0 — Oracle Always Free (TRUE forever, $0) — RECOMMENDED

1. Sign up at https://cloud.oracle.com (card required for verification, never charged on Always Free).
2. Compute → Instances → Create Instance.
   - Image: Ubuntu 22.04/24.04
   - Shape: **VM.Standard.E2.1.Micro** (Always Free) or Ampere A1 (4 OCPU free)
   - Paste `cloud-init.yaml` into Advanced → User data (optional).
   - Add your SSH public key.
3. After creation, open port 80/443/8787 in the VCN security list (Networking → VCN → Security Lists → Ingress: TCP 80, 443, 8787 from 0.0.0.0/0).
4. Get a free DuckDNS subdomain + token at https://www.duckdns.org.
5. SSH in and run ONE command:
   ```bash
   sudo bash /opt/job-agent/bootstrap.sh <your-subdomain> <your-duckdns-token>
   ```
   (If you didn't use cloud-init, first: `git clone <repo> /opt/job-agent`)
6. Done. Your forever public HTTPS URL:
   ```
   https://<your-subdomain>.duckdns.org
   ```

## Option D — VPS (true "forever", ~$4/mo)

DigitalOcean/Hetzner droplet:

```bash
sudo apt install nodejs npm
git clone <your-repo> /opt/job-agent
cd /opt/job-agent
sudo ./install.sh   # sets up systemd, always-on
```

Then point a domain A-record at the droplet IP.

## After deploy

- Open your public URL in any browser on any device.
- The standalone site (`site/index.html`) can also point at the public agent URL via the "Connect" box.
