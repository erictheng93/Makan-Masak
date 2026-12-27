import {
  ensureManagementAuthToken,
  managementApi,
  unwrapApiPayload,
} from "@/services/api";

export type PolicyScopeType = "country" | "market";

export interface PolicyScope {
  type: PolicyScopeType;
  id: string;
}

export interface PolicyDefinition {
  key: string;
  merge: "ceiling_deny" | "ceiling_allow" | "default" | "platform_cap";
  scopes: PolicyScopeType[];
  ui: { kind: "list"; options: string[] } | { kind: "bps" };
}

export interface PolicyScopeState {
  scopeType: PolicyScopeType;
  scopeId: string;
  policies: Record<
    string,
    { value: unknown; updatedBy: string | null; updatedAt: number }
  >;
  restaurantsWithoutCountry?: number;
}

export interface PolicyMarket {
  id: string;
  name: string;
  city: string;
}

const policyPath = (scope: PolicyScope, key: string) =>
  `/admin/policies/${scope.type}/${encodeURIComponent(scope.id)}/${key}`;

export const platformPoliciesService = {
  async registry(): Promise<PolicyDefinition[]> {
    await ensureManagementAuthToken();
    const response = await managementApi.get<{
      definitions: PolicyDefinition[];
    }>("/admin/policies/registry");
    return unwrapApiPayload<{ definitions: PolicyDefinition[] }>(response.data)
      .definitions;
  },

  async list(scope: PolicyScope): Promise<PolicyScopeState> {
    await ensureManagementAuthToken();
    const response = await managementApi.get<PolicyScopeState>(
      "/admin/policies",
      { scope_type: scope.type, scope_id: scope.id },
    );
    return unwrapApiPayload<PolicyScopeState>(response.data);
  },

  /** `acknowledge`: the count of shops without a country the admin confirmed. */
  async set(
    scope: PolicyScope,
    key: string,
    value: unknown,
    acknowledge?: number,
  ): Promise<void> {
    await ensureManagementAuthToken();
    await managementApi.put(policyPath(scope, key), {
      value,
      ...(acknowledge === undefined
        ? {}
        : { acknowledgeRestaurantsWithoutCountry: acknowledge }),
    });
  },

  async clear(scope: PolicyScope, key: string): Promise<void> {
    await ensureManagementAuthToken();
    await managementApi.delete(policyPath(scope, key));
  },

  /** The endpoint caps a page at 100; walk every page. */
  async listMarkets(): Promise<PolicyMarket[]> {
    const all: PolicyMarket[] = [];
    for (let page = 1; ; page += 1) {
      const response = await managementApi.get<{
        markets: PolicyMarket[];
        total: number;
      }>("/markets", { limit: 100, page });
      const result = unwrapApiPayload<{
        markets: PolicyMarket[];
        total: number;
      }>(response.data);
      all.push(...result.markets);
      if (result.markets.length === 0 || all.length >= result.total) return all;
    }
  },
};
