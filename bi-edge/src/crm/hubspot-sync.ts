/**
 * HubSpot CRM sync — calla → HubSpot, one-way, watermark-based, idempotent.
 *
 * Active iff HUBSPOT_ACCESS_TOKEN is set. Dry-run by default
 * (HUBSPOT_DRY_RUN, default "true"): real READS against HubSpot (so the dry
 * run reports what WOULD be created vs updated) but zero writes and no
 * cursor/mapping persistence — re-running a dry run is always safe.
 *
 * Object mapping (see docs/integrations-workspace-hubspot.md):
 *   lead + email        → contact   (upsert by email)
 *   lead company        → company   (upsert by name)
 *   company → lead      → association type 1
 *   stage ≥ approved    → deal      (created once, id kept in crm_objects)
 *   lead ↔ deal         → association type 4
 *   stage transitions   → deal stage_id (pipeline: custom "Bi-Agent" or the
 *                           portal default, stages resolved by label)
 *
 * Cursor: crm_state("cursor") = max processed leads.updated_at. A hard error
 * stops the run WITHOUT advancing past the failing lead — the next tick
 * resumes there. Soft per-lead issues (skips) never stop the run.
 */

import type Database from "better-sqlite3";
import { HubSpotClient, HsError } from "./hubspot-client.js";
import { leadEmailAddresses } from "../reply-match.js";

export interface CrmSyncSummary {
  enabled: boolean;
  dryRun: boolean;
  reason: string | null;
  pipeline: string | null;
  scanned: number;
  synced: number;
  skippedNoEmail: number;
  skippedStage: number;
  contactsCreated: number;
  contactsUpdated: number;
  companiesCreated: number;
  companiesUpdated: number;
  dealsCreated: number;
  dealsUpdated: number;
  associations: number;
  /** Leads skipped because HubSpot rejected their data (400 validation, e.g.
   *  INVALID_EMAIL) — the cursor still advances past them. */
  skippedBadData: number;
  errors: string[];
  cursorBefore: string | null;
  cursorAfter: string | null;
  /** True when the run stopped early on a hard error (cursor not advanced past it). */
  stopped: boolean;
}

interface CrmRow {
  external_id: string;
  meta: string | null;
}

interface PipelineInfo {
  id: string;
  label: string;
  stages: Array<{ id: string; label: string; order: number; inactive: boolean }>;
}

const BATCH_LIMIT = 500;

/** Stages that get a deal object. (raw/research stages stay contact+company only.) */
const DEAL_STAGES = new Set(["approved", "sent", "replied", "opted_out"]);
/** Stages never pushed to the CRM at all. */
const EXCLUDED_STAGES = new Set(["raw", "rejected", "archived"]);

const CUSTOM_PIPELINE_STAGES = [
  "Approved",
  "Contacted",
  "Replied",
  "Meeting Booked",
  "Won",
  "Opted Out",
];

function isTrue(v: string | undefined): boolean {
  return v === "true" || v === "1";
}

function str(env: Record<string, unknown>, key: string): string {
  const v = env[key];
  return typeof v === "string" ? v : v === undefined || v === null ? "" : String(v);
}

// ── crm_objects / crm_state access ────────────────────────────────────────

function getCrmObject(
  db: Database.Database,
  leadKey: string,
  kind: string,
): { id: string; meta: Record<string, unknown> } | null {
  const row = db
    .prepare("SELECT external_id, meta FROM crm_objects WHERE lead_key = ? AND kind = ?")
    .get(leadKey, kind) as CrmRow | undefined;
  if (!row) return null;
  let meta: Record<string, unknown> = {};
  try {
    meta = row.meta ? JSON.parse(row.meta) : {};
  } catch {
    meta = {};
  }
  return { id: row.external_id, meta };
}

function setCrmObject(
  db: Database.Database,
  leadKey: string,
  kind: string,
  id: string,
  meta: Record<string, unknown>,
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO crm_objects (lead_key, kind, external_id, meta, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(lead_key, kind) DO UPDATE SET
       external_id = excluded.external_id,
       meta = excluded.meta,
       updated_at = excluded.updated_at`,
  ).run(leadKey, kind, id, JSON.stringify(meta), now, now);
}

function getCrmState(db: Database.Database, key: string): string | null {
  const row = db.prepare("SELECT value FROM crm_state WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

function setCrmState(db: Database.Database, key: string, value: string): void {
  db.prepare(
    `INSERT INTO crm_state (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, value, new Date().toISOString());
}

// ── Pipeline / stage resolution ───────────────────────────────────────────

async function resolvePipeline(
  client: HubSpotClient,
  db: Database.Database,
  name: string,
  allowWrite: boolean,
): Promise<PipelineInfo | null> {
  const cacheKey = `pipeline:${name}`;
  const cached = getCrmState(db, cacheKey);
  if (cached) {
    try {
      return JSON.parse(cached) as PipelineInfo;
    } catch {
      /* fall through to re-resolve */
    }
  }

  const pipelines = await client.listDealPipelines();
  let pipeline = pipelines.find((p) => p.label === name);
  if (!pipeline && allowWrite) {
    try {
      pipeline = {
        id: await client.createDealPipeline(name, CUSTOM_PIPELINE_STAGES),
        label: name,
      };
    } catch {
      /* pipeline-write scope missing — fall back to default below */
    }
  }
  if (!pipeline) {
    pipeline = pipelines.find((p) => p.label === "default") ?? pipelines[0] ?? null;
  }
  if (!pipeline) return null;

  const stages = (await client.listDealStages(pipeline.id)).sort((a, b) => a.order - b.order);
  const info: PipelineInfo = { id: pipeline.id, label: pipeline.label, stages };
  if (allowWrite) setCrmState(db, cacheKey, JSON.stringify(info));
  return info;
}

/**
 * Map our lead stage to a deal stage. Exact labels win when the custom
 * "Bi-Agent" pipeline is in use; otherwise fuzzy label match against the
 * portal's stages (works on the default pipeline too).
 */
export function pickDealStage(
  pipeline: PipelineInfo,
  stage: string,
  hasBooking: boolean,
): { id: string; label: string } | null {
  const open = pipeline.stages.filter((s) => !s.inactive && !/closed/i.test(s.label));
  const exact = (label: string) => pipeline.stages.find((s) => s.label === label && !s.inactive);

  if (stage === "opted_out") {
    return exact("Opted Out") ?? pipeline.stages.find((s) => /lost/i.test(s.label) && !s.inactive) ?? null;
  }
  if (hasBooking) {
    return (
      exact("Meeting Booked") ??
      open.find((s) => /meet|book|prop|negot/i.test(s.label)) ??
      null
    );
  }
  if (stage === "replied") {
    return (
      exact("Replied") ??
      open.find((s) => /repl|interest|qualif/i.test(s.label)) ??
      open[0] ??
      null
    );
  }
  if (stage === "sent") {
    return exact("Contacted") ?? open[0] ?? null;
  }
  // approved (and anything else deal-worthy)
  return exact("Approved") ?? open[0] ?? null;
}

// ── Lead → property builders ──────────────────────────────────────────────

interface LeadRow {
  key: string;
  name: string;
  website: string | null;
  city: string | null;
  address: string | null;
  emails: string | null;
  phones: string | null;
  contact_name: string | null;
  contact_role: string | null;
  stage: string;
  updated_at: string;
}

function firstPhone(phones: string | null): string {
  if (!phones) return "";
  try {
    const parsed = JSON.parse(phones);
    if (Array.isArray(parsed)) {
      const p = parsed[0];
      if (typeof p === "string") return p;
      if (p && typeof p === "object") {
        return String((p as any).number ?? (p as any).phone ?? (p as any).value ?? "");
      }
    }
    return typeof parsed === "string" ? parsed : "";
  } catch {
    return phones.trim();
  }
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

function contactProps(lead: LeadRow): Record<string, unknown> {
  const email = leadEmailAddresses(lead)[0] ?? "";
  const name = lead.contact_name && lead.contact_name.trim() ? lead.contact_name.trim() : "";
  const { first, last } = splitName(name);
  const props: Record<string, unknown> = { email, lifecyclestage: "lead" };
  if (first) props.firstname = first;
  if (last) props.lastname = last;
  const phone = firstPhone(lead.phones);
  if (phone) props.phone = phone;
  if (lead.contact_role) props.jobtitle = lead.contact_role;
  return props;
}

function companyProps(lead: LeadRow): Record<string, unknown> {
  const props: Record<string, unknown> = { name: lead.name };
  if (lead.website) props.website = lead.website;
  if (lead.city) props.city = lead.city;
  if (lead.address) props.address = lead.address;
  return props;
}

// ── Main entry ────────────────────────────────────────────────────────────

export interface RunCrmSyncOpts {
  fetchImpl?: typeof fetch;
  /** Test hook: base retry delay. */
  retryBaseMs?: number;
  log?: (msg: string) => void;
}

export async function runCrmSync(
  db: Database.Database,
  env: Record<string, unknown>,
  opts: RunCrmSyncOpts = {},
): Promise<CrmSyncSummary> {
  const log = opts.log ?? (() => {});
  const summary: CrmSyncSummary = {
    enabled: false,
    dryRun: false,
    reason: null,
    pipeline: null,
    scanned: 0,
    synced: 0,
    skippedNoEmail: 0,
    skippedStage: 0,
    contactsCreated: 0,
    contactsUpdated: 0,
    companiesCreated: 0,
    companiesUpdated: 0,
    dealsCreated: 0,
    dealsUpdated: 0,
    associations: 0,
    skippedBadData: 0,
    errors: [],
    cursorBefore: null,
    cursorAfter: null,
    stopped: false,
  };

  const token = str(env, "HUBSPOT_ACCESS_TOKEN").trim();
  if (!token) {
    summary.reason = "HUBSPOT_ACCESS_TOKEN not set — sync disabled";
    return summary;
  }
  summary.enabled = true;
  const dryRun = isTrue(str(env, "HUBSPOT_DRY_RUN") || "true");
  summary.dryRun = dryRun;

  const client = new HubSpotClient({
    token,
    fetchImpl: opts.fetchImpl,
    retryBaseMs: opts.retryBaseMs ?? 500,
    baseUrl: str(env, "HUBSPOT_API_BASE") || undefined,
  });
  const pipelineName = str(env, "HUBSPOT_PIPELINE_NAME") || "Bi-Agent";

  // Pipeline/stages: needed only for deal writes; a read failure in dry-run
  // degrades to "pipeline unknown" instead of failing the run.
  let pipeline: PipelineInfo | null = null;
  try {
    pipeline = await resolvePipeline(client, db, pipelineName, !dryRun);
    summary.pipeline = pipeline?.label ?? null;
  } catch (e) {
    if (!dryRun) throw e;
    summary.reason = `pipeline lookup failed (dry-run continues): ${e instanceof Error ? e.message : String(e)}`;
  }

  const cursorBefore = getCrmState(db, "cursor");
  summary.cursorBefore = cursorBefore;
  // First run with no cursor: default to a full backfill of current leads;
  // HUBSPOT_FIRST_SYNC_ALL=false restricts to the last 24h instead.
  const cursor =
    cursorBefore ??
    (isTrue(str(env, "HUBSPOT_FIRST_SYNC_ALL") || "true")
      ? "1970-01-01T00:00:00.000Z"
      : new Date(Date.now() - 24 * 3600 * 1000).toISOString());

  const leads = db
    .prepare(
      `SELECT key, name, website, city, address, emails, phones,
              contact_name, contact_role, stage, updated_at
       FROM leads
       WHERE updated_at > ?
       ORDER BY updated_at ASC
       LIMIT ${BATCH_LIMIT}`,
    )
    .all(cursor) as LeadRow[];
  summary.scanned = leads.length;

  const hasBooking = (leadKey: string): boolean => {
    const row = db
      .prepare("SELECT id FROM bookings WHERE lead_key = ? AND status = 'confirmed' LIMIT 1")
      .get(leadKey);
    return Boolean(row);
  };

  let lastProcessedAt: string | null = null;
  // The Developer Platform host (api.hubspot.com) does not expose the
  // association-CREATE endpoints (404); reads work. Associations are
  // therefore best-effort: warn once per run and keep the objects in sync
  // unlinked. On the classic API (api.hubapi.com) the links work normally.
  const assocWarned: Record<string, boolean> = {};
  const associate = async (
    label: string,
    fn: () => Promise<void>,
  ): Promise<boolean> => {
    try {
      await fn();
      summary.associations++;
      return true;
    } catch (e) {
      if (!assocWarned[label]) {
        assocWarned[label] = true;
        log(
          `associations unavailable on this API host (${
            e instanceof Error ? e.message.slice(0, 120) : String(e)
          }) — objects will sync unlinked; links resume if the endpoint exists (classic api.hubapi.com)`,
        );
      }
      return false;
    }
  };

  for (const lead of leads) {
    if (EXCLUDED_STAGES.has(lead.stage)) {
      summary.skippedStage++;
      lastProcessedAt = lead.updated_at;
      continue;
    }
    const email = leadEmailAddresses(lead)[0];
    if (!email) {
      summary.skippedNoEmail++;
      lastProcessedAt = lead.updated_at;
      continue;
    }

    try {
      // ── Contact ────────────────────────────────────────────────────────
      const cProps = contactProps(lead);
      let contact = getCrmObject(db, lead.key, "contact");
      if (!contact) {
        // Real READ in both modes — the dry run reports existing vs new.
        const existingId = await client.findContactByEmail(email);
        if (existingId) {
          contact = { id: existingId, meta: { adopted: true } };
        } else {
          contact = {
            id: dryRun ? `dry-run-contact-${lead.key}` : await client.createContact(cProps),
            meta: { props: cProps },
          };
          if (dryRun) summary.contactsCreated++;
        }
        if (!dryRun) {
          if (!("props" in (contact.meta ?? {}))) {
            // adopted: top up empty standard fields once
            const updates: Record<string, unknown> = {};
            for (const k of ["firstname", "lastname", "phone", "jobtitle"]) {
              if (cProps[k] !== undefined) updates[k] = cProps[k];
            }
            if (Object.keys(updates).length > 0) {
              await client.updateContact(contact.id, updates);
              summary.contactsUpdated++;
            }
          } else {
            summary.contactsCreated++;
          }
          setCrmObject(db, lead.key, "contact", contact.id, contact.meta);
        }
      } else {
        // Previously synced: refresh only when stored props are now missing
        // values we have (e.g. phone discovered after first sync).
        const stored = (contact.meta?.props ?? {}) as Record<string, unknown>;
        const updates: Record<string, unknown> = {};
        for (const k of ["firstname", "lastname", "phone", "jobtitle"]) {
          if (cProps[k] !== undefined && stored[k] === undefined) updates[k] = cProps[k];
        }
        if (Object.keys(updates).length > 0) {
          if (!dryRun) {
            await client.updateContact(contact.id, updates);
            contact.meta = { ...contact.meta, props: { ...stored, ...updates } };
            setCrmObject(db, lead.key, "contact", contact.id, contact.meta);
          }
          summary.contactsUpdated++;
        }
      }

      // ── Company ────────────────────────────────────────────────────────
      let company = getCrmObject(db, lead.key, "company");
      if (!company) {
        const coProps = companyProps(lead);
        let companyId: string;
        if (dryRun) {
          const existingId = await client.findCompanyByName(lead.name);
          companyId = existingId ?? `dry-run-company-${lead.key}`;
          if (!existingId) summary.companiesCreated++;
        } else {
          const existingId = await client.findCompanyByName(lead.name);
          if (existingId) {
            // Adopt the existing company: link + remember, keep the run going
            // (the lead still needs its deal below).
            companyId = existingId;
            company = { id: existingId, meta: { adopted: true } };
            await associate("company→contact", () =>
              client.associateCompanyContact(companyId, contact.id));
            setCrmObject(db, lead.key, "company", companyId, company.meta);
          } else {
            companyId = await client.createCompany(coProps);
            company = { id: companyId, meta: { props: coProps } };
            summary.companiesCreated++;
            await associate("company→contact", () =>
              client.associateCompanyContact(companyId, contact.id));
            setCrmObject(db, lead.key, "company", companyId, company.meta);
          }
        }
      } else if (!dryRun) {
        // keep the association fresh (idempotent no-op when present)
        const co = company;
        await associate("company→contact", () =>
          client.associateCompanyContact(co.id, contact.id));
      }

      // ── Deal ───────────────────────────────────────────────────────────
      if (DEAL_STAGES.has(lead.stage)) {
        const booking = hasBooking(lead.key);
        const target = pipeline ? pickDealStage(pipeline, lead.stage, booking) : null;
        if (target) {
          let deal = getCrmObject(db, lead.key, "deal");
          if (!deal) {
            const dealId = dryRun
              ? `dry-run-deal-${lead.key}`
              : await client.createDeal({
                  // internal property names — valid on both API hosts
                  dealname: lead.name,
                  pipeline: pipeline!.id,
                  dealstage: target.id,
                });
            summary.dealsCreated++;
            deal = { id: dealId, meta: { stage: target.label } };
            if (!dryRun) {
              await associate("contact→deal", () =>
                client.associateContactDeal(contact.id, dealId));
              setCrmObject(db, lead.key, "deal", dealId, deal.meta);
            }
          } else if (String(deal.meta?.stage ?? "") !== target.label && !dryRun) {
            await client.updateDeal(deal.id, { dealstage: target.id });
            summary.dealsUpdated++;
            deal = { ...deal, meta: { ...deal.meta, stage: target.label } };
            setCrmObject(db, lead.key, "deal", deal.id, deal.meta);
          }
        }
      }

      summary.synced++;
      lastProcessedAt = lead.updated_at;
    } catch (e) {
      const hs = e instanceof HsError ? ` [${e.code} ${e.status}]` : "";
      const msg = `lead ${lead.key}: ${e instanceof Error ? e.message : String(e)}${hs}`;
      summary.errors.push(msg);
      log(msg);
      // HubSpot 400 = THIS lead's data is invalid (e.g. INVALID_EMAIL on a
      // dead harvested domain). Retrying it will keep failing, but it must
      // not poison the whole run: skip the lead, keep the cursor moving.
      // Everything else (auth 401/403, network, 5xx) stops the run and the
      // cursor holds before the failing lead — next tick retries from there.
      if (e instanceof HsError && e.status === 400) {
        summary.skippedBadData++;
        lastProcessedAt = lead.updated_at;
        continue;
      }
      summary.stopped = true;
      break;
    }
  }

  if (!dryRun && lastProcessedAt && lastProcessedAt > cursor) {
    setCrmState(db, "cursor", lastProcessedAt);
  }
  summary.cursorAfter = !dryRun && lastProcessedAt && lastProcessedAt > cursor
    ? lastProcessedAt
    : cursorBefore;

  log(
    `crm sync: ${summary.synced}/${summary.scanned} synced` +
      ` (contacts +${summary.contactsCreated}/~${summary.contactsUpdated},` +
      ` companies +${summary.companiesCreated}/~${summary.companiesUpdated},` +
      ` deals +${summary.dealsCreated}/~${summary.dealsUpdated},` +
      ` assoc ${summary.associations}, skipped ${summary.skippedNoEmail} no-email /` +
      ` ${summary.skippedStage} stage / ${summary.skippedBadData} bad-data)${
        summary.stopped ? " — STOPPED, cursor held" : ""
      }`,
  );
  return summary;
}
