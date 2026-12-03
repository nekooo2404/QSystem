# QTask / QHRM operations rollout

Additive implementation: do not merge or deploy until database-backed integration tests and staging acceptance have passed.

## QTask
- Project operations endpoint: scoped tasks, stages, milestones, methodology, archived status, material requests and posted cash vouchers.
- List / Kanban / 14-day Gantt, project phase creation, task start/deadline/estimated hours.
- Workload estimate spreads hours over Mon–Fri (8h/day), removes approved leave and inactive staff from capacity, flags overload or missing estimates; manager approves transfers.
- QSupply: requests linked to project; catalog identity validated, approve/reject/edit quantities and cost, aggregate outstanding requests by product; purchase order tracks receipt.
- QFinance: project budget and linked task expense/receipt; cashflow based on posted vouchers, explicitly not accrual profit.
- Individual KPI/OKR goals may use project task-completion data for the review period; final review freezes progress. Team/company goal hierarchy not yet implemented.

## QHRM
- HR records list: contracts, decisions, alerts; searchable, role scoped, periodic refresh. Profile private data restricted to self, HR, director.
- Draft -> submitted -> approved/rejected; separate creator/approver. External signed contract attachment is required for activation. This is an attestation of an external signing process, **not a digital signature**.
- Decision draft -> submitted -> approved/rejected -> applied; application on/after effective date updates assignment or job title in same transaction.
- Private S3 upload/download with short-lived credentials; legacy public document URLs blocked in HR UI. Migrate and revoke all legacy objects before go-live. Configure private bucket, encryption, scanning and retention.
- Worker hourly reminder sweep for contracts and insurance due on 30/14/7/1/0/-1-day thresholds, idempotent per record/day/recipient.

## Check before production
1. Back up DB, apply all four migrations in staging with the normal migration owner; check RLS role grants and app worker. Verify notifications without duplicate delivery.
2. Test director, HR, employees, managers and specialist roles across two tenants; test denied cross-tenant requests and private document download.
3. Test project lifecycle, task transfer, leave overlap, approval and PO receipt, finance draft/approval/posting, milestone concurrency, linked goals and finalization.
4. Test contracts/signature attachment with valid private storage and rejection of absent file, self-approval, invalid dates; review payroll contract-effective-date rules independently.
5. Validate 360/768/1440px screens, keyboard and assistive tech. This branch has not been visually accepted against reference images.
6. Integration prerequisites remaining: authorized digital-signature provider (CA and verification callback), flexible conditional approval routes for records, enterprise goal hierarchy, customizable reporting, accounting-defined accrual profit.
