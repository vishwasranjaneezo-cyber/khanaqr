# KhanaQR (`khanaqr.in`) — Multi-Restaurant QR Menu, WhatsApp Order & UPI Pay Web App

Ek zero-backend, mobile-first, multi-restaurant web app jo aap **SEO package ke saath FREE** de sakte hain.

## Features
- **Multi-Restaurant / Café Switcher + Onboarding** (`?store=<slug>`)
- **Digital QR Menu** — Photo Grid / Menu Card List toggle, search, Veg / Bestsellers filter, In Stock / Sold Out toggle, aur **Physical Menu Card Photos** lightbox
- **Direct WhatsApp Ordering (0% Commission)** — Dine-In (`?table=4`), Pickup & Delivery + customer photo note preview
- **GPay / PhonePe / Paytm Direct Payment** — Upload shop QR photo (**auto-captures UPI ID** via `BarcodeDetector` + `jsQR`), OR enter mobile number + app handle chip, 1-tap payment deep-links, exact-amount dynamic UPI QR
- **Smart Google Review Booster** (`?view=review`) — Paste any GMB / Google Maps / Place ID link → auto-converts to direct 1-tap Google Review popup; 4–5★ → Google Review, 1–3★ → Private Owner WhatsApp
- **3-in-1 Printable Table QR Standee Studio** — Menu QR / Review QR / Direct UPI Payment QR, 3 print themes, Download High-Res PNG (1020×1480) & Print
- **Auto Local SEO Schema (JSON-LD)** + **Standalone Live Client HTML Exporter**

---

## GitHub + Netlify Auto-Deploy Setup (Ek Baar Setup → Lifetime Auto-Update!)

Har baar Netlify pe nayi site banane ki zaroorat nahi hai:

1. **GitHub par Naya Repo Banao:** https://github.com/new
   - Repo name: `khanaqr`
   - **Public** ya **Private** choose karo → **Create repository**
2. **Files Upload / Push Karo:**
   - **Easy (Browser se):** Repo mein **uploading an existing file** pe click karo aur `index.html`, `styles.css`, `app.js`, `qr.js`, `netlify.toml`, `README.md` upload karke **Commit changes** dabao.
   - **Pro (Git CLI se):**
     ```powershell
     cd "C:\Users\Admin\.gemini\antigravity\scratch\restaurant-smart-kit"
     git init
     git add .
     git commit -m "Initial KhanaQR web app"
     git branch -M main
     git remote add origin https://github.com/YOUR-USERNAME/khanaqr.git
     git push -u origin main
     ```
3. **Netlify ko GitHub se Connect Karo (Sirf Ek Baar):**
   - https://app.netlify.com → **Add new site** → **Import an existing project** → **Deploy with GitHub**
   - Apna `khanaqr` repo select karo → **Deploy site** *(build command blank chhod do, publish directory `.` already `netlify.toml` mein set hai!)*
4. **Auto-Update Magic:**
   - Ab jab bhi aap GitHub pe koi file update karoge (ya `git push` karoge), **wahi SAME Netlify URL 10 second mein automatically update ho jayega!**

## Bonus: GitHub Pages (100% Free Alternative)
- Repo → **Settings** → **Pages** → Source: `Deploy from a branch` → Branch: `main` / `/ (root)` → **Save**.
- Live link milega: `https://YOUR-USERNAME.github.io/khanaqr/`
