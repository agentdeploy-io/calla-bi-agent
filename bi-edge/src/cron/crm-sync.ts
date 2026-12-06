/// <reference types="@cloudflare/workers-types" />

import Database from "better-sqlite3";
import type DatabaseType from "better-sqlite3";
import { SCHEMA_V1, runMigrations } from "../db/index.js";
import { runCrmSync } from "../crm/hubspot-sync.js";

function initDb(): DatabaseType.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_V1);
  runMigrations(db);
  return db;
}

/**
 * HubSpot CRM sync cron (`crm_sync`).
 * No-op with a summary when HUBSPOT_ACCESS_TOKEN is not configured.
 */
export async function crmSyncCron(
  env: Record<string, unknown>,
  externalDb?: DatabaseType.Database,
): Promise<ReturnType<typeof runCrmSync>> {
  const db = externalDb ?? initDb();
  return runCrmSync(db, env);
}
