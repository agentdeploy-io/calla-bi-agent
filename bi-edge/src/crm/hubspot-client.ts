/**
 * HubSpot CRM v3 client — thin, SDK-free, Worker-safe.
 *
 * Talks to https://api.hubapi.com (portal-agnostic — the private app token
 * already scopes the portal). Retries 429/5xx with Retry-After backoff.
 * No retry on 4xx (auth/scope errors surface immediately — misconfiguration
 * must fail loud, not spin).
 *
 * The client is fetch-injectable for tests; `retryBaseMs` is injectable so
 * tests don't sleep.
 */

export class HsError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "HsError";
  }
}

export interface HsClientOpts {
  token: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  /** Base delay for 429/5xx backoff (Retry-After wins when present). */
  retryBaseMs?: number;
}

interface HsResult<T> {
  results?: T[];
  id?: string;
}

export class HubSpotClient {
  private token: string;
  private doFetch: typeof fetch;
  private maxRetries: number;
  private retryBaseMs: number;

  constructor(opts: HsClientOpts) {
    this.token = opts.token;
    this.doFetch = opts.fetchImpl ?? fetch;
    this.maxRetries = opts.maxRetries ?? 3;
    this.retryBaseMs = opts.retryBaseMs ?? 500;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      let res: Response;
      try {
        res = await this.doFetch(`https://api.hubapi.com${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${this.token}`,
            "Content-Type": "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (e) {
        // Network-level failure (DNS/timeout): retryable like 5xx.
        lastError = e;
        if (attempt < this.maxRetries) {
          await this.sleep(this.retryBaseMs * 2 ** attempt);
          continue;
        }
        throw new HsError(0, "NETWORK", e instanceof Error ? e.message : String(e));
      }

      if (res.ok) {
        if (res.status === 204) return undefined as T;
        return (await res.json()) as T;
      }

      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < this.maxRetries) {
        const ra = Number(res.headers.get("retry-after"));
        const delay =
          Number.isFinite(ra) && ra > 0 ? ra * 1000 : this.retryBaseMs * 2 ** attempt;
        if (res.body) await res.body.cancel().catch(() => {});
        await this.sleep(delay);
        lastError = new HsError(res.status, "RETRYABLE", `HTTP ${res.status}`);
        continue;
      }

      const err = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new HsError(
        res.status,
        String(err.error ?? ""),
        String(err.message ?? `HTTP ${res.status} for ${method} ${path}`),
      );
    }
    throw lastError instanceof Error ? lastError : new HsError(0, "EXHAUSTED", "retries exhausted");
  }

  // ── Contacts ────────────────────────────────────────────────────────────

  /** Find an existing contact by exact email; null when none. */
  async findContactByEmail(email: string): Promise<string | null> {
    const out = await this.request<HsResult<{ id: string }>>("POST",
      "/crm/v3/objects/contacts/batch/read?limit=10",
      {
        properties: ["email"],
        filterGroups: [
          { filters: [{ propertyName: "email", operator: "EQ", value: email }] },
        ],
      });
    return out.results?.[0]?.id ?? null;
  }

  async createContact(props: Record<string, unknown>): Promise<string> {
    const out = await this.request<{ id: string }>("POST", "/crm/v3/objects/contacts", {
      properties: props,
    });
    if (!out.id) throw new HsError(500, "NO_ID", "HubSpot create contact returned no id");
    return out.id;
  }

  async updateContact(id: string, props: Record<string, unknown>): Promise<void> {
    await this.request<void>("PATCH", `/crm/v3/objects/contacts/${id}`, { properties: props });
  }

  // ── Companies ───────────────────────────────────────────────────────────

  /** Find an existing company by exact name; null when none. */
  async findCompanyByName(name: string): Promise<string | null> {
    const out = await this.request<HsResult<{ id: string }>>("POST",
      "/crm/v3/objects/companies/batch/read?limit=10",
      {
        properties: ["name"],
        filterGroups: [
          { filters: [{ propertyName: "name", operator: "EQ", value: name }] },
        ],
      });
    return out.results?.[0]?.id ?? null;
  }

  async createCompany(props: Record<string, unknown>): Promise<string> {
    const out = await this.request<{ id: string }>("POST", "/crm/v3/objects/companies", {
      properties: props,
    });
    if (!out.id) throw new HsError(500, "NO_ID", "HubSpot create company returned no id");
    return out.id;
  }

  async updateCompany(id: string, props: Record<string, unknown>): Promise<void> {
    await this.request<void>("PATCH", `/crm/v3/objects/companies/${id}`, { properties: props });
  }

  // ── Deals ───────────────────────────────────────────────────────────────

  async listDealPipelines(): Promise<Array<{ id: string; label: string }>> {
    const out = await this.request<HsResult<{ id: string; label: string }>>(
      "GET", "/crm/v3/pipelines/deals?limit=100");
    return out.results ?? [];
  }

  /** Create a deal pipeline with the given stage labels (order preserved). */
  async createDealPipeline(name: string, stageLabels: string[]): Promise<string> {
    const out = await this.request<{ id: string }>("POST", "/crm/v3/pipelines/deals", {
      label: name,
      stages: stageLabels.map((label) => ({ label })),
    });
    if (!out.id) throw new HsError(500, "NO_ID", "HubSpot create pipeline returned no id");
    return out.id;
  }

  async listDealStages(pipelineId: string): Promise<
    Array<{ id: string; label: string; order: number; inactive: boolean }>
  > {
    const out = await this.request<
      HsResult<{ id: string; label: string; order?: number; inactive?: boolean }>
    >("GET", `/crm/v3/pipelines/deals/${pipelineId}/stages?limit=100`);
    return (out.results ?? []).map((s) => ({
      id: s.id,
      label: s.label,
      order: s.order ?? 0,
      inactive: Boolean(s.inactive),
    }));
  }

  async createDeal(props: Record<string, unknown>): Promise<string> {
    const out = await this.request<{ id: string }>("POST", "/crm/v3/objects/deals", {
      properties: props,
    });
    if (!out.id) throw new HsError(500, "NO_ID", "HubSpot create deal returned no id");
    return out.id;
  }

  async updateDeal(id: string, props: Record<string, unknown>): Promise<void> {
    await this.request<void>("PATCH", `/crm/v3/objects/deals/${id}`, { properties: props });
  }

  // ── Associations ────────────────────────────────────────────────────────
  // HUBSPOT_DEFINED types: 1 = company → contact, 4 = contact → deal.
  // Creating the same association twice is a no-op server-side (idempotent).

  /** Link a company to a contact (type 1). */
  async associateCompanyContact(companyId: string, contactId: string): Promise<void> {
    await this.request<void>(
      "POST",
      "/crm/v3/associations/companies/contacts/batch/associate",
      {
        inputs: [
          {
            from: companyId,
            to: contactId,
            types: [{ associationCategory: "HUBSPOT_DEFINED", associationType: 1 }],
          },
        ],
      },
    );
  }

  /** Link a contact to a deal (type 4). */
  async associateContactDeal(contactId: string, dealId: string): Promise<void> {
    await this.request<void>(
      "POST",
      "/crm/v3/associations/contacts/deals/batch/associate",
      {
        inputs: [
          {
            from: contactId,
            to: dealId,
            types: [{ associationCategory: "HUBSPOT_DEFINED", associationType: 4 }],
          },
        ],
      },
    );
  }
}
