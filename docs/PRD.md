# KiranaPro – Finalized Product Requirements Document (v1.0)

- **Date:** 5 December 2026
- **Category:** Kirana / Grocery Store Management ERP + POS + Delivery Management
- **Platforms:** Unified Responsive Web App (320px–1440px+) + Installable Mobile PWA
- **Architecture:** Single Next.js + TypeScript modular monolith, Firebase (Firestore + Firebase Auth) with local-dev persistence fallback, IndexedDB offline billing + automatic sync, **no Docker**.

## Finalized Section 22 Decisions
1. **Business Model:** One owner with multiple branches (`businessId` + `storeId` isolation on every branch-scoped record, enabling seamless expansion from 1 shop to multiple branches).
2. **Database & Auth:** Firebase (Firestore + Firebase Auth), paired with server-side validation (`firebase-admin` + HMAC HTTP-only session cookies) and deterministic integer-paise financial math.
3. **Hosting:** Cloud hosting (Vercel / Firebase App Hosting) without Docker.
4. **Offline Billing:** Full offline billing + automatic synchronization via IndexedDB, UUID v4 idempotency keys, and server-side stock conflict flagging.
5. **Implementation Plan:** Stage-by-stage delivery starting with **Release 1 (Stages 01–05)**:
   - Stage 01: Project setup, responsive unified layout, PWA manifest/service worker, authentication & RBAC
   - Stage 02: Business & multi-branch settings, users, staff approvals, audit logs
   - Stage 03: Product & category management (variants, pack sizes, GST/HSN, barcode generation, Excel import/export, price history)
   - Stage 04: Inventory & stock movements (batches, MFG/expiry dates, FEFO deduction, adjustments, inter-branch transfers, physical verification, alerts)
   - Stage 05: POS billing & invoice printing (barcode scanner, search, held bills, item/bill discounts, CGST/SGST/IGST, Cash/UPI/Card/Bank/Udhaar/Split payments, 58mm/80mm/A4 receipts, WhatsApp share, returns & refunds, offline queue + sync)

## Core Non-Negotiable Rules
- Exact-once inventory deduction on completed sales; cancelled/failed sales never deduct stock.
- Offline sales are never silently dropped or allowed to overwrite newer inventory; conflicts are flagged for owner review.
- Every server API verifies authentication, role permissions, `businessId`, and `storeId`.
- All monetary values are computed in integer paise (`1 INR = 100 paise`) to prevent floating-point drift.
