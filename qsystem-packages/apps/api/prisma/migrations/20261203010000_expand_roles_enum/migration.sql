-- Phase 1A: Expand Role enum with 6 domain-specialist roles (non-destructive).
-- Executed in its own migration so PostgreSQL commits the new enum values
-- before subsequent migrations reference them in RLS policies and seed rows.

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'HR';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'WAREHOUSE';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'BUYER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ASSET_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'MARKETER';
