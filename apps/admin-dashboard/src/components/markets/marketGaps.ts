import type {
  MarketCatalogCoverage,
  MarketCatalogGapVendor,
} from "@/services/marketsService";
import type { MarketPublicReadiness } from "@/utils/marketPublicReadiness";

export type GapFix = {
  testid: string;
  label: string;
  run: (vendor: MarketCatalogGapVendor) => void;
};

export type GapGroup = {
  label: string;
  vendors: MarketCatalogGapVendor[];
  fixes: GapFix[];
};

type Translate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export function readinessSummary(
  t: Translate,
  readiness: MarketPublicReadiness | undefined,
) {
  if (!readiness) return t("platformMarkets.readiness.unknown");
  return readiness.ready
    ? t("platformMarkets.readiness.ready")
    : t("platformMarkets.readiness.score", { score: readiness.score });
}

export const vendorGapName = (vendor: MarketCatalogGapVendor) =>
  vendor.stallNumber ? `${vendor.name} (${vendor.stallNumber})` : vendor.name;

/** The vendor lists a coverage report names, each with the buttons that fix it. */
export function catalogGapGroups(
  t: Translate,
  coverage: MarketCatalogCoverage | undefined,
  {
    prefix = "",
    manage,
    edit,
  }: {
    prefix?: string;
    manage: (
      vendor: MarketCatalogGapVendor,
      target: "products" | "services",
    ) => void;
    /** Stall numbers and positions are edited here; absent after an import. */
    edit?: () => void;
  },
): GapGroup[] {
  const fix = (testid: string, label: string, run: GapFix["run"]): GapFix => ({
    testid: `${prefix}${testid}`,
    label: t(`platformMarkets.fix.${label}`),
    run,
  });
  const toProducts = (vendor: MarketCatalogGapVendor) =>
    manage(vendor, "products");
  const toServices = (vendor: MarketCatalogGapVendor) =>
    manage(vendor, "services");
  const groups: Array<
    [string, MarketCatalogGapVendor[] | undefined, GapFix[]]
  > = [
    [
      "products",
      coverage?.missingProductVendors,
      [fix("manage-products", "products", toProducts)],
    ],
    [
      "services",
      coverage?.missingServiceVendors,
      [fix("manage-services", "services", toServices)],
    ],
    [
      "bookingUrls",
      coverage?.missingBookingUrlVendors,
      [fix("manage-booking-url", "bookingUrls", toServices)],
    ],
    [
      "stallNumbers",
      edit && coverage?.missingStallNumberVendors,
      [fix("manage-stall", "stallNumbers", () => edit?.())],
    ],
    [
      "mapPositions",
      edit && coverage?.missingMapPositionVendors,
      [fix("manage-map-position", "mapPositions", () => edit?.())],
    ],
    [
      "entrypoints",
      coverage?.missingSearchEntrypointVendors,
      edit
        ? [
            fix("manage-entrypoint-products", "products", toProducts),
            fix("manage-entrypoint-services", "services", toServices),
          ]
        : [],
    ],
  ];

  return groups.flatMap(([key, vendors, fixes]) =>
    vendors?.length
      ? [{ label: t(`platformMarkets.gaps.${key}`), vendors, fixes }]
      : [],
  );
}
