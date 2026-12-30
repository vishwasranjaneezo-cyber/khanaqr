# KhanaQR (`khanaqr1.netlify.app`) — Real-Time Cloud QR Menu, WhatsApp Order & UPI Pay

A modern, mobile-first, multi-restaurant SaaS web app with **real-time cloud sync** (powered by Supabase + Realtime) so every dish you add or edit immediately appears on every customer's QR scan — no reprinting required!

## Key Features
- **Live Cloud QR Sync + Realtime Updates:** Menu items, prices, stock toggles (`In Stock` / `Sold Out`), shop Open/Closed status, UPI settings, and GMB review links sync directly to Supabase Postgres. Open customer menus refresh automatically in real time!
- **PIN-Protected Owner Panel:** Every restaurant has its own bcrypt-hashed **Owner PIN** protecting menu edits, UPI payment QR, incoming orders, repeat customer CRM, and store deletion. *(Demo stores use PIN `1234` — change anytime under Profile, GMB & PIN.)*
- **Live Orders / Kitchen Queue:** Every WhatsApp order is also logged with an Order ID (e.g. `#KQ-1001`) so owners can manage `New → Preparing → Ready → Completed` right inside the Owner Panel.
- **Multi-Restaurant / Café Switcher + Onboarding:** Create unlimited cloud-backed restaurants with unique `?store=<slug>` links.
- **Digital QR Menu:** Photo Grid / Card List toggle, search, Veg / Bestsellers filter, sorting (`Featured`, `Bestsellers`, `Price Low → High / High → Low`), Warm / Dark theme toggle, and physical menu card lightbox.
- **Direct WhatsApp Ordering (0% Commission) + UPI Pay:** Dine-In (`?table=4`), Pickup & Delivery, auto-capture UPI ID from uploaded QR photo (`BarcodeDetector` + `jsQR`), 1-tap GPay / PhonePe / Paytm deep-links, exact-amount dynamic UPI QR.
- **Smart Google Review Booster (`?view=review`):** Paste any GMB / Google Maps / Place ID link → auto-converts to direct 1-tap review link; 4–5★ → Google Review, 1–3★ → Private Owner WhatsApp.
- **Dynamic Table QR Standee Studio + Bulk A4 Sheet:** 3-in-1 standee (Menu / Review / UPI), 3 themes, Download High-Res PNG (1020×1480), Print Standee, AND **Batch Print Tables 1–12** on a single A4 sheet!
- **Offline Fallback & Backup:** Works with cached `localStorage` if offline, plus JSON backup/import and standalone offline HTML export.

## Auto-Deploy Setup
Pushing updates to `main` on `vishwasranjaneezo-cyber/khanaqr` automatically deploys live to Netlify.
