import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import type DatabaseType from "better-sqlite3";
import { runMigrations } from "../db/index.js";
import { runCrmSync, pickDealStage } from "../crm/hubspot-sync.js";

// ── fixtures ────────────────────────────────────────────────────────────────

function createTestDb(): DatabaseType.Database {
  const db = new Database(":memory:");
  runMigrations(db);
  return db;
}

function insertLead(
  db: DatabaseType.Database,
  lead: {
    key: string;
    name: string;
    email?: string | null;
    stage?: string;
    contactName?: string;
    phone?: string;
    updatedAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO leads (key, country, name, website, emails, phones, contact_name,
                        contact_role, stage, status, created_at, updated_at)
     VALUES (?, 'UK', ?, 'https://${lead.key.replace(/\//g, "-")}.co.uk', ?, ?, ?, 'Founder',
             ?, ?, ?, ?)`,
  ).run(
    lead.key,
    lead.name,
    lead.email === undefined ? JSON.stringify([{ address: "owner@x.co.uk", kind: "role", mx_ok: true }]) : lead.email,
    lead.phone === undefined ? null : JSON.stringify([{ number: lead.phone }]),
    lead.contactName ?? null,
    lead.stage ?? "sent",
    lead.stage ?? "sent",
    "2026-12-01T00:00:00.000Z",
    lead.updatedAt,
  );
}

interface MockHandler {
  match: (url: string, method: string, body: unknown) => boolean;
  respond: () => { status?: number; body?: unknown; headers?: Record<string, string> };
}

function mockHubSpot(handlers: MockHandler[]) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fetchImpl = (async (input: unknown, init?: unknown) => {
    const url = String(input);
    const i = (init ?? {}) as { method?: string; body?: string };
    const method = i.method ?? "GET";
    const body = i.body ? JSON.parse(i.body) : undefined;
    calls.push({ url, method, body });
    const h = handlers.find((x) => x.match(url, method, body));
    if (!h) throw new Error(`unmocked ${method} ${url}`);
    const r = h.respond();
    const status = r.status ?? 200;
    // 204/null-body statuses must not carry a body (fetch spec).
    const noBody = status === 204 || status === 205 || status === 304 || r.body === undefined;
    return new Response(noBody ? null : JSON.stringify(r.body), {
      status,
      headers: noBody ? {} : { "content-type": "application/json", ...(r.headers ?? {}) },
    });
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

const PIPELINE_ID = "pip-1";
const STAGES = [
  { id: "st-approved", label: "Approved", order: 0 },
  { id: "st-contacted", label: "Contacted", order: 1 },
  { id: "st-replied", label: "Replied", order: 2 },
  { id: "st-booked", label: "Meeting Booked", order: 3 },
  { id: "st-won", label: "Won", order: 4 },
  { id: "st-optout", label: "Opted Out", order: 5 },
];

function standardHandlers(nextId: { n: number }) {
  return [
    {
      match: (u: string) => u.includes("/crm/v3/pipelines/deals") && u.includes("stages"),
      respond: () => ({ body: { results: STAGES } }),
    },
    {
      match: (u: string) => u.endsWith("/crm/v3/pipelines/deals") || u.includes("/crm/v3/pipelines/deals?"),
      respond: () => ({ body: { results: [{ id: PIPELINE_ID, label: "Bi-Agent" }] } }),
    },
    {
      match: (_u: string, m: string, b: unknown) =>
        m === "POST" && /\/crm\/v3\/objects\/(contacts|companies)\/search/.test(_u) &&
        Array.isArray((b as any)?.filterGroups),
      respond: () => ({ body: { results: [] } }), // nothing exists yet
    },
    {
      match: (u: string, m: string) => m === "POST" && u.endsWith("/crm/v3/objects/contacts"),
      respond: () => ({ body: { id: `c${nextId.n++}` } }),
    },
    {
      match: (u: string, m: string) => m === "POST" && u.endsWith("/crm/v3/objects/companies"),
      respond: () => ({ body: { id: `co${nextId.n++}` } }),
    },
    {
      match: (u: string, m: string) => m === "POST" && u.endsWith("/crm/v3/objects/deals"),
      respond: () => ({ body: { id: `d${nextId.n++}` } }),
    },
    {
      match: (_u: string, m: string) => m === "PATCH",
      respond: () => ({ status: 204, body: {} }),
    },
    {
      match: (_u: string, m: string) => m === "POST" && _u.includes("/associations/"),
      respond: () => ({ status: 204, body: {} }),
    },
  ];
}

const ENV_ON = { HUBSPOT_ACCESS_TOKEN: "test-token", HUBSPOT_DRY_RUN: "false" };
const ENV_DRY = { HUBSPOT_ACCESS_TOKEN: "test-token" }; // dry-run default true

// ── tests ───────────────────────────────────────────────────────────────────

describe("crm sync", () => {
  it("is disabled without a token (no fetch at all)", async () => {
    const db = createTestDb();
    const m = mockHubSpot([]);
    const s = await runCrmSync(db, {}, { fetchImpl: m.fetch });
    expect(s.enabled).toBe(false);
    expect(s.reason).toContain("HUBSPOT_ACCESS_TOKEN");
    expect(m.calls).toHaveLength(0);
  });

  it("dry run: reads only, reports what would be created, persists nothing", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/acme", name: "Acme Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    const m = mockHubSpot(standardHandlers({ n: 0 }));
    const s = await runCrmSync(db, ENV_DRY, { fetchImpl: m.fetch, retryBaseMs: 1 });

    expect(s.enabled).toBe(true);
    expect(s.dryRun).toBe(true);
    expect(s.synced).toBe(1);
    expect(s.contactsCreated).toBe(1);
    expect(s.companiesCreated).toBe(1);
    expect(s.dealsCreated).toBe(1);
    // zero writes
    const writes = m.calls.filter(
      (c) => (c.method === "POST" && /\/crm\/v3\/objects\/(contacts|companies|deals)$/.test(c.url)) ||
             c.method === "PATCH" || c.url.includes("/associations/"),
    );
    expect(writes).toHaveLength(0);
    // nothing persisted, cursor not advanced
    expect((db.prepare("SELECT COUNT(*) n FROM crm_objects").get() as any).n).toBe(0);
    expect(s.cursorAfter).toBeNull();
  });

  it("real run: contact + company + deal + associations, cursor advances", async () => {
    const db = createTestDb();
    insertLead(db, {
      key: "uk/acme", name: "Acme Ltd", contactName: "Jane Smith", phone: "+44 7700 900001",
      stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z",
    });
    insertLead(db, { key: "uk/beta", name: "Beta Co", stage: "replied", updatedAt: "2026-12-05T01:00:00.000Z" });
    const m = mockHubSpot(standardHandlers({ n: 0 }));
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });

    expect(s.stopped).toBe(false);
    expect(s.synced).toBe(2);
    expect(s.contactsCreated).toBe(2);
    expect(s.companiesCreated).toBe(2);
    expect(s.dealsCreated).toBe(2);
    expect(s.associations).toBe(4); // 2 company→contact + 2 contact→deal

    const contactCreate = m.calls.find(
      (c) => c.method === "POST" && c.url.endsWith("/crm/v3/objects/contacts"),
    );
    expect((contactCreate?.body as any).properties.firstname).toBe("Jane");
    expect((contactCreate?.body as any).properties.lastname).toBe("Smith");
    expect((contactCreate?.body as any).properties.phone).toBe("+44 7700 900001");

    const dealCreate = m.calls.filter((c) => c.method === "POST" && c.url.endsWith("/crm/v3/objects/deals"));
    expect(dealCreate).toHaveLength(2);
    const stageIds = dealCreate.map((c) => (c.body as any).properties.dealstage);
    expect(stageIds).toContain("st-contacted"); // sent
    expect(stageIds).toContain("st-replied");   // replied
    expect(dealCreate.every((c) => (c.body as any).properties.pipeline === PIPELINE_ID)).toBe(true);
    expect(dealCreate.every((c) => typeof (c.body as any).properties.dealname === "string")).toBe(true);

    // mappings persisted + cursor advanced
    const rows = (db.prepare("SELECT kind, external_id FROM crm_objects ORDER BY lead_key, kind").all()) as any[];
    expect(rows).toHaveLength(6);
    expect(s.cursorAfter).toBe("2026-12-05T01:00:00.000Z");
  });

  it("re-run after a full batch is a no-op (cursor advanced)", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/acme", name: "Acme Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    const h1 = { n: 0 };
    await runCrmSync(db, ENV_ON, { fetchImpl: mockHubSpot(standardHandlers(h1)).fetch, retryBaseMs: 1 });
    const m = mockHubSpot(standardHandlers(h1));
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });
    expect(s.scanned).toBe(0);
    expect(s.synced).toBe(0);
  });

  it("stage advance updates the existing deal (no duplicate deal)", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/acme", name: "Acme Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    await runCrmSync(db, ENV_ON, { fetchImpl: mockHubSpot(standardHandlers({ n: 0 })).fetch, retryBaseMs: 1 });

    // prospect replies → stage advances, updated_at bumps past the cursor
    db.prepare("UPDATE leads SET stage = 'replied', status = 'replied', updated_at = ? WHERE key = 'uk/acme'")
      .run("2026-12-05T06:00:00.000Z");
    const m = mockHubSpot(standardHandlers({ n: 99 }));
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });

    expect(s.synced).toBe(1);
    expect(s.dealsCreated).toBe(0);
    expect(s.dealsUpdated).toBe(1);
    const dealId = (db.prepare("SELECT external_id FROM crm_objects WHERE kind = 'deal'").get() as any).external_id;
    const patch = m.calls.find((c) => c.method === "PATCH" && c.url.endsWith(`/crm/v3/objects/deals/${dealId}`));
    expect((patch?.body as any).properties.dealstage).toBe("st-replied");
    // exactly one deal for the lead
    expect((db.prepare("SELECT COUNT(*) n FROM crm_objects WHERE kind = 'deal'").get() as any).n).toBe(1);
  });

  it("adopts an existing company instead of duplicating it", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/acme", name: "Acme Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    const handlers = standardHandlers({ n: 0 });
    // company search returns an existing company
    handlers[2].respond = () => ({ body: { results: [{ id: "existing-co-1" }] } });
    const m = mockHubSpot(handlers);
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });

    expect(s.companiesCreated).toBe(0);
    expect(s.associations).toBe(2); // adopted company→contact + contact→deal
    const companyRow = db.prepare("SELECT * FROM crm_objects WHERE kind = 'company'").get() as any;
    expect(companyRow.external_id).toBe("existing-co-1");
    // the deal was still created for this lead
    expect(s.dealsCreated).toBe(1);
  });

  it("skips leads without email and excluded stages, but advances the cursor", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/noemail", name: "NoEmail Ltd", email: null, stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    insertLead(db, { key: "uk/rawco", name: "Raw Co", stage: "raw", updatedAt: "2026-12-05T01:00:00.000Z" });
    const m = mockHubSpot(standardHandlers({ n: 0 }));
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });
    expect(s.skippedNoEmail).toBe(1);
    expect(s.skippedStage).toBe(1);
    expect(s.synced).toBe(0);
    expect(s.cursorAfter).toBe("2026-12-05T01:00:00.000Z");
  });

  it("retries 429 with Retry-After, then succeeds", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/acme", name: "Acme Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    let throttled = false;
    const handlers = standardHandlers({ n: 0 });
    const origPipeline = handlers[1].respond;
    handlers[1].respond = () => {
      if (!throttled) {
        throttled = true;
        return { status: 429, headers: { "retry-after": "0" }, body: { message: "slow down" } };
      }
      return origPipeline();
    };
    const m = mockHubSpot(handlers);
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });
    expect(s.stopped).toBe(false);
    expect(s.synced).toBe(1);
    expect(m.calls.filter((c) => c.url.includes("/crm/v3/pipelines/deals") && c.url.includes("stages")).length).toBeGreaterThanOrEqual(1);
  });

  it("400 (invalid email) skips the bad lead without blocking the run", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/bad", name: "Bad Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    insertLead(db, { key: "uk/good", name: "Good Ltd", stage: "sent", updatedAt: "2026-12-05T01:00:00.000Z" });
    const handlers = standardHandlers({ n: 0 });
    // contact create for the first lead (updated_at ASC → bad first) 400s
    let contactCreates = 0;
    handlers[3].respond = () => {
      contactCreates++;
      if (contactCreates === 1) {
        return { status: 400, body: { message: "Email address x@dead.example is invalid", error: "validation_failed" } };
      }
      return { body: { id: `c${contactCreates}` } };
    };
    const m = mockHubSpot(handlers);
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });
    expect(s.stopped).toBe(false);
    expect(s.skippedBadData).toBe(1);
    expect(s.synced).toBe(1); // the good lead went through
    expect(s.errors).toHaveLength(1);
    expect(s.errors[0]).toContain("uk/bad");
    // cursor advances past BOTH leads (bad one is dead data, not retriable)
    expect(s.cursorAfter).toBe("2026-12-05T01:00:00.000Z");
  });

  it("association endpoint 404 (Developer Platform host) degrades gracefully", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/acme", name: "Acme Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    const handlers = standardHandlers({ n: 0 });
    // association CREATEs are not exposed on the new platform host
    handlers[7].respond = () => ({ status: 404, body: {} });
    const m = mockHubSpot(handlers);
    const s = await runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 });
    expect(s.stopped).toBe(false);
    expect(s.synced).toBe(1);
    expect(s.associations).toBe(0);
    expect(s.contactsCreated).toBe(1);
    expect(s.companiesCreated).toBe(1);
    expect(s.dealsCreated).toBe(1);
  });

  it("401 (auth) stops the run and holds the cursor", async () => {
    const db = createTestDb();
    insertLead(db, { key: "uk/one", name: "One Ltd", stage: "sent", updatedAt: "2026-12-05T00:00:00.000Z" });
    const handlers = standardHandlers({ n: 0 });
    // pipeline list 401s before any lead work
    handlers[1].respond = () => ({ status: 401, body: { message: "Invalid token", error: "invalid_token" } });
    const m = mockHubSpot(handlers);
    await expect(runCrmSync(db, ENV_ON, { fetchImpl: m.fetch, retryBaseMs: 1 })).rejects.toMatchObject({ status: 401 });
    // cursor untouched
    const row = db.prepare("SELECT value FROM crm_state WHERE key = 'cursor'").get() as { value: string } | undefined;
    expect(row).toBeUndefined();
  });
});

describe("pickDealStage", () => {
  const pipeline = {
    id: "p",
    label: "Bi-Agent",
    stages: STAGES.map((s) => ({ ...s, inactive: false })),
  };
  const defaultPipeline = {
    id: "p2",
    label: "default",
    stages: [
      { id: "s1", label: "Created", order: 0, inactive: false },
      { id: "s2", label: "Qualified To Talk", order: 1, inactive: false },
      { id: "s3", label: "Proposal Sent", order: 2, inactive: false },
      { id: "s4", label: "Closed Won", order: 3, inactive: false },
      { id: "s5", label: "Closed Lost", order: 4, inactive: false },
    ],
  };

  it("maps exact labels on the custom pipeline", () => {
    expect(pickDealStage(pipeline, "approved", false)?.label).toBe("Approved");
    expect(pickDealStage(pipeline, "sent", false)?.label).toBe("Contacted");
    expect(pickDealStage(pipeline, "replied", false)?.label).toBe("Replied");
    expect(pickDealStage(pipeline, "replied", true)?.label).toBe("Meeting Booked");
    expect(pickDealStage(pipeline, "opted_out", false)?.label).toBe("Opted Out");
  });

  it("falls back to fuzzy labels on the default pipeline", () => {
    expect(pickDealStage(defaultPipeline, "approved", false)?.label).toBe("Created");
    expect(pickDealStage(defaultPipeline, "sent", false)?.label).toBe("Created");
    expect(pickDealStage(defaultPipeline, "replied", false)?.label).toBe("Qualified To Talk");
    expect(pickDealStage(defaultPipeline, "replied", true)?.label).toBe("Proposal Sent");
    expect(pickDealStage(defaultPipeline, "opted_out", false)?.label).toBe("Closed Lost");
  });
});
