import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { redirect, useFetcher, useNavigate } from "react-router";
import { useState, useEffect } from "react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  createBxgyDiscount,
  fetchFunctionId,
} from "../utils/discount.server";
import { writeDiscountConfig } from "../utils/discount-config.server";
import type { Config, Rule } from "../utils/discount-config.server";

const SAVE_BAR_ID = "new-discount-save-bar";

// ─── Loader ──────────────────────────────────────────────────────────────────

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return null;
};

// ─── Action ──────────────────────────────────────────────────────────────────

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const name = String(formData.get("name") ?? "").trim();

  if (!name) return { error: "Title is required." };

  const raw = formData.get("configJson");
  if (typeof raw !== "string" || !raw) return { error: "Missing config data." };

  let config: Config;
  try {
    config = JSON.parse(raw) as Config;
  } catch {
    return { error: "Invalid config data." };
  }

  const startsAt = String(formData.get("startsAt") ?? "").trim();
  const endsAt = String(formData.get("endsAt") ?? "").trim() || null;
  const combinesWithRaw = formData.get("combinesWithJson");
  const combinesWith =
    typeof combinesWithRaw === "string" && combinesWithRaw
      ? (JSON.parse(combinesWithRaw) as {
          orderDiscounts: boolean;
          productDiscounts: boolean;
          shippingDiscounts: boolean;
        })
      : undefined;

  try {
    const functionId = await fetchFunctionId(admin);
    if (!functionId) {
      return {
        error:
          "BXGY function not found. Ensure the Shopify Function extension is deployed.",
      };
    }

    const discountGid = await createBxgyDiscount(admin, name, functionId, "PRODUCT", {
      startsAt: startsAt ? new Date(startsAt).toISOString() : new Date().toISOString(),
      endsAt: endsAt ? new Date(endsAt).toISOString() : null,
      combinesWith,
    });
    await writeDiscountConfig(admin, discountGid, config);

    return redirect(`/app/discounts/${discountGid.split("/").pop()}`);
  } catch (e) {
    return { error: `Failed to create discount: ${e}` };
  }
};

// ─── Default rule ─────────────────────────────────────────────────────────────

function makeDefaultRule(): Rule {
  return {
    id: crypto.randomUUID(),
    rule_type: "mix_match_cheapest",
    enabled: true,
    prerequisite_collections: [],
    prerequisite_min_quantity: 1,
    prerequisite_variants: [],
    target_collections: [],
    target_variants: [],
    discount_type: "free",
    discount_value: null,
    tiers_json: null,
    target_selection: null,
    priority: 0,
    prerequisite_product_ids: [],
    target_product_ids: [],
    target_quantity: null,
    purchase_type: null,
  };
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function NewDiscount() {
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const fetcher = useFetcher<{ error?: string }>();
  const isSubmitting = fetcher.state === "submitting";

  const [title, setTitle] = useState<string>("");
  const [rule, setRule] = useState<Rule>(() => makeDefaultRule());
  const [startDate, setStartDate] = useState<string>(
    new Date().toISOString().split("T")[0]
  );
  const [endDate, setEndDate] = useState<string>("");
  const [hasEndDate, setHasEndDate] = useState<boolean>(false);
  const [eligibility, setEligibility] = useState<string>("all");
  const [combinesWith, setCombinesWith] = useState<{
    orderDiscounts: boolean;
    productDiscounts: boolean;
    shippingDiscounts: boolean;
  }>({ orderDiscounts: false, productDiscounts: false, shippingDiscounts: false });

  // Show save bar immediately — this is an unsaved document
  useEffect(() => {
    shopify.saveBar.show(SAVE_BAR_ID);
    return () => {
      shopify.saveBar.hide(SAVE_BAR_ID);
    };
  }, [shopify]);

  function updateRule(patch: Partial<Rule>) {
    setRule((prev) => ({ ...prev, ...patch }));
  }

  function handleSave() {
    const name = title.trim();
    if (!name) {
      shopify.toast.show("Title is required", { isError: true });
      return;
    }
    const config: Config = {
      enabled: true,
      discount_application_strategy: "FIRST",
      rules: [rule],
    };
    fetcher.submit(
      {
        name,
        configJson: JSON.stringify(config),
        startsAt: startDate,
        endsAt: hasEndDate ? endDate : "",
        combinesWithJson: JSON.stringify(combinesWith),
      },
      { method: "POST" }
    );
  }

  function handleDiscard() {
    shopify.saveBar.hide(SAVE_BAR_ID);
    navigate("/app");
  }

  async function openCollectionPicker(field: "prerequisite" | "target") {
    const currentIds =
      field === "prerequisite"
        ? rule.prerequisite_collections
        : rule.target_collections;

    const result = await shopify.resourcePicker({
      type: "collection",
      multiple: true,
      selectionIds: currentIds.map((id) => ({ id })),
    });

    if (!result) return;
    const newIds = result.selection.map((r: { id: string }) => r.id);
    updateRule(
      field === "prerequisite"
        ? { prerequisite_collections: newIds }
        : { target_collections: newIds }
    );
  }

  async function openProductPicker(field: "prerequisite" | "target") {
    const currentIds =
      field === "prerequisite"
        ? (rule.prerequisite_product_ids ?? [])
        : (rule.target_product_ids ?? []);

    const result = await shopify.resourcePicker({
      type: "product",
      multiple: true,
      selectionIds: currentIds.map((id) => ({ id })),
    });

    if (!result) return;
    const newIds = result.selection.map((r: { id: string }) => r.id);
    updateRule(
      field === "prerequisite"
        ? { prerequisite_product_ids: newIds }
        : { target_product_ids: newIds }
    );
  }

  async function openVariantPicker() {
    const result = await shopify.resourcePicker({
      type: "variant",
      multiple: true,
      selectionIds: rule.target_variants.map((id) => ({ id })),
    });

    if (!result) return;
    const newIds = result.selection.map((r: { id: string }) => r.id);
    updateRule({ target_variants: newIds });
  }

  const isTiered = rule.rule_type === "tiered";

  const prereqCollCount = rule.prerequisite_collections.length;
  const prereqProdCount = (rule.prerequisite_product_ids ?? []).length;
  const targetCollCount = rule.target_collections.length;
  const targetProdCount = (rule.target_product_ids ?? []).length;
  const targetVarCount = rule.target_variants.length;

  return (
    <>
      <ui-save-bar id={SAVE_BAR_ID}>
        <button
          variant="primary"
          onClick={handleSave}
          {...(isSubmitting ? { loading: true } : {})}
        >
          Save
        </button>
        <button onClick={handleDiscard}>Discard</button>
      </ui-save-bar>

      <s-page heading="Create discount" inlineSize="large">
        {fetcher.data?.error && (
          <s-banner tone="critical">{fetcher.data.error}</s-banner>
        )}

        <s-stack direction="@container (min-inline-size: 768px) inline" gap="base" alignItems="start">
          {/* LEFT COLUMN */}
          <div style={{ flex: 1, minWidth: 0 }}>
          <s-stack direction="block" gap="base">

            {/* Buy X Get Y */}
            <s-section heading="Buy X Get Y">
              <s-stack direction="block" gap="base">
                <s-text-field
                  label="Title"
                  value={title}
                  placeholder="Buy X Get Y - Summer Sale"
                  onInput={(e: Event) =>
                    setTitle((e.target as HTMLInputElement).value)
                  }
                />
                <s-box>
                  <s-stack direction="block" gap="tight">
                    <s-text fontWeight="semibold">Method</s-text>
                    <s-text tone="subdued">Automatic discount</s-text>
                    <s-text tone="subdued" fontSize="small">
                      Applies automatically — no code required.
                    </s-text>
                  </s-stack>
                </s-box>
              </s-stack>
            </s-section>

            {/* Customer buys */}
            <s-section heading="Customer buys">
              <s-stack direction="block" gap="base">
                <s-select
                  label="Rule type"
                  value={rule.rule_type}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                    updateRule({ rule_type: e.target.value })
                  }
                >
                  <s-option value="mix_match_cheapest">
                    Mix &amp; Match (cheapest free/discounted)
                  </s-option>
                  <s-option value="cross_category">Cross Category</s-option>
                  <s-option value="tiered">Tiered Volume</s-option>
                </s-select>

                <s-stack direction="inline" gap="base">
                  <s-number-field
                    label="Minimum quantity of items"
                    value={rule.prerequisite_min_quantity ?? 1}
                    min={1}
                    step={1}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      updateRule({
                        prerequisite_min_quantity:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                  <s-select
                    label="Purchase type"
                    value={rule.purchase_type ?? "BOTH"}
                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                      updateRule({
                        purchase_type:
                          e.target.value === "BOTH" ? null : e.target.value,
                      })
                    }
                  >
                    <s-option value="ONE_TIME">One-time purchase</s-option>
                    <s-option value="SUBSCRIPTION">Subscription</s-option>
                    <s-option value="BOTH">One-time and subscription</s-option>
                  </s-select>
                </s-stack>

                <s-stack direction="block" gap="tight">
                  <s-text fontWeight="semibold">Any items from</s-text>
                  <s-stack direction="inline" gap="tight">
                    <s-button
                      variant="secondary"
                      onClick={() => openCollectionPicker("prerequisite")}
                    >
                      {prereqCollCount > 0
                        ? `${prereqCollCount} collection${prereqCollCount === 1 ? "" : "s"}`
                        : "Browse collections"}
                    </s-button>
                    <s-button
                      variant="secondary"
                      onClick={() => openProductPicker("prerequisite")}
                    >
                      {prereqProdCount > 0
                        ? `${prereqProdCount} product${prereqProdCount === 1 ? "" : "s"}`
                        : "Browse products"}
                    </s-button>
                  </s-stack>
                </s-stack>
              </s-stack>
            </s-section>

            {/* Customer gets */}
            <s-section heading="Customer gets">
              <s-stack direction="block" gap="base">
                <s-text tone="subdued" fontSize="small">
                  Items that receive the discount when the customer meets the buying
                  conditions.
                </s-text>

                <s-stack direction="block" gap="tight">
                  <s-text fontWeight="semibold">Any items from</s-text>
                  <s-stack direction="inline" gap="tight">
                    <s-button
                      variant="secondary"
                      onClick={() => openCollectionPicker("target")}
                    >
                      {targetCollCount > 0
                        ? `${targetCollCount} collection${targetCollCount === 1 ? "" : "s"}`
                        : "Browse collections"}
                    </s-button>
                    <s-button
                      variant="secondary"
                      onClick={() => openProductPicker("target")}
                    >
                      {targetProdCount > 0
                        ? `${targetProdCount} product${targetProdCount === 1 ? "" : "s"}`
                        : "Browse products"}
                    </s-button>
                    <s-button variant="secondary" onClick={openVariantPicker}>
                      {targetVarCount > 0
                        ? `${targetVarCount} variant${targetVarCount === 1 ? "" : "s"}`
                        : "Browse variants"}
                    </s-button>
                  </s-stack>
                </s-stack>

                {!isTiered ? (
                  <>
                    <s-select
                      label="Discount"
                      value={rule.discount_type ?? "free"}
                      onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                        updateRule({ discount_type: e.target.value })
                      }
                    >
                      <s-option value="free">Free (100% off)</s-option>
                      <s-option value="percentage">Percentage off</s-option>
                      <s-option value="fixed">Fixed amount off</s-option>
                    </s-select>

                    {rule.discount_type && rule.discount_type !== "free" && (
                      <s-number-field
                        label={
                          rule.discount_type === "percentage"
                            ? "Percentage"
                            : "Amount"
                        }
                        value={rule.discount_value ?? undefined}
                        min={0}
                        step={rule.discount_type === "fixed" ? 0.01 : 1}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          updateRule({
                            discount_value:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      />
                    )}
                  </>
                ) : (
                  <s-text tone="subdued" fontSize="small">
                    Discount tiers can be configured after creation.
                  </s-text>
                )}
              </s-stack>
            </s-section>

            {/* Active dates */}
            <s-section heading="Active dates">
              <s-stack direction="block" gap="base">
                <DateField
                  label="Start date"
                  value={startDate}
                  onChange={(v) => setStartDate(v)}
                />
                <s-checkbox
                  label="Set end date"
                  checked={hasEndDate || undefined}
                  onChange={(e: Event) => setHasEndDate((e.target as HTMLInputElement).checked)}
                />
                {hasEndDate && (
                  <DateField
                    label="End date"
                    value={endDate}
                    onChange={(v) => setEndDate(v)}
                  />
                )}
              </s-stack>
            </s-section>

            {/* Combinations */}
            <s-section heading="Combinations">
              <s-stack direction="block" gap="base">
                <s-paragraph tone="subdued">
                  This discount can be combined with:
                </s-paragraph>
                <CheckboxField
                  label="Product discounts"
                  checked={combinesWith.productDiscounts}
                  onChange={(v) =>
                    setCombinesWith((prev) => ({ ...prev, productDiscounts: v }))
                  }
                />
                <CheckboxField
                  label="Order discounts"
                  checked={combinesWith.orderDiscounts}
                  onChange={(v) =>
                    setCombinesWith((prev) => ({ ...prev, orderDiscounts: v }))
                  }
                />
                <CheckboxField
                  label="Shipping discounts"
                  checked={combinesWith.shippingDiscounts}
                  onChange={(v) =>
                    setCombinesWith((prev) => ({ ...prev, shippingDiscounts: v }))
                  }
                />
              </s-stack>
            </s-section>

            {/* Eligibility */}
            <s-section heading="Eligibility">
              <s-stack direction="block" gap="base">
                <s-paragraph tone="subdued">Available on all sales channels</s-paragraph>
                <s-choice-list
                  name="eligibility"
                  onChange={(e: Event) => setEligibility((e.target as any).values?.[0] ?? "all")}
                >
                  <s-choice value="all" {...(eligibility === "all" ? { checked: true } : {})}>All customers</s-choice>
                  <s-choice value="segments" {...(eligibility === "segments" ? { checked: true } : {})}>Specific customer segments</s-choice>
                  <s-choice value="customers" {...(eligibility === "customers" ? { checked: true } : {})}>Specific customers</s-choice>
                </s-choice-list>
              </s-stack>
            </s-section>

          </s-stack>
          </div>

          {/* RIGHT SIDEBAR */}
          <div style={{ width: "300px", flexShrink: 0 }}>
            <NewDiscountSidebar
              title={title}
              rule={rule}
              combinesWith={combinesWith}
              startDate={startDate}
              hasEndDate={hasEndDate}
              endDate={endDate}
            />
          </div>
        </s-stack>
      </s-page>
    </>
  );
}

// ─── Helper components ────────────────────────────────────────────────────────

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <s-date-field
      label={label}
      value={value}
      onChange={(e: Event) => onChange((e.target as HTMLInputElement).value)}
    />
  );
}

function CheckboxField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <s-checkbox
      label={label}
      checked={checked || undefined}
      onChange={(e: Event) => onChange((e.target as HTMLInputElement).checked)}
    />
  );
}

const RULE_TYPE_LABELS: Record<string, string> = {
  mix_match_cheapest: "Mix & Match (cheapest free)",
  cross_category: "Cross Category",
  tiered: "Tiered Volume",
};

function NewDiscountSidebar({
  title,
  rule,
  combinesWith,
  startDate,
  hasEndDate,
  endDate,
}: {
  title: string;
  rule: Rule;
  combinesWith: {
    orderDiscounts: boolean;
    productDiscounts: boolean;
    shippingDiscounts: boolean;
  };
  startDate: string;
  hasEndDate: boolean;
  endDate: string;
}) {
  const displayTitle = title.trim() || "New discount";
  const ruleTypeLabel = RULE_TYPE_LABELS[rule.rule_type] ?? rule.rule_type;
  const combinesWithList = [
    combinesWith.productDiscounts && "product",
    combinesWith.orderDiscounts && "order",
    combinesWith.shippingDiscounts && "shipping",
  ].filter(Boolean);

  const sectionStyle: React.CSSProperties = {
    padding: "16px 20px",
    borderTop: "1px solid #e1e3e5",
  };

  const headingStyle: React.CSSProperties = {
    margin: "0 0 8px 0",
    fontSize: "13px",
    fontWeight: 600,
    color: "#202223",
  };

  return (
    <div
      style={{
        backgroundColor: "#fff",
        border: "1px solid #e1e3e5",
        borderRadius: "8px",
        overflow: "hidden",
      }}
    >
      {/* Name + will-be-active badge */}
      <div style={{ padding: "16px 20px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "8px",
            marginBottom: "4px",
          }}
        >
          <span style={{ fontWeight: 600, fontSize: "14px", color: "#202223" }}>
            {displayTitle}
          </span>
          <span
            style={{
              display: "inline-block",
              padding: "2px 10px",
              borderRadius: "12px",
              fontSize: "12px",
              fontWeight: 600,
              backgroundColor: "#e3f1df",
              color: "#108043",
            }}
          >
            Active
          </span>
        </div>
        <div style={{ fontSize: "13px", color: "#637381" }}>Automatic</div>
      </div>

      {/* Type */}
      <div style={sectionStyle}>
        <h3 style={headingStyle}>Type</h3>
        <p style={{ margin: "0 0 4px 0", fontSize: "14px", color: "#202223" }}>
          Buy X Get Y
        </p>
        <div style={{ fontSize: "13px", color: "#637381" }}>Function discount</div>
      </div>

      {/* Details */}
      <div style={sectionStyle}>
        <h3 style={headingStyle}>Details</h3>
        <ul
          style={{
            margin: 0,
            padding: "0 0 0 16px",
            fontSize: "13px",
            color: "#202223",
            lineHeight: "1.6",
          }}
        >
          <li>All customers</li>
          <li>For Online Store</li>
          <li>{ruleTypeLabel}</li>
          {combinesWithList.length > 0 ? (
            <li>Combines with: {combinesWithList.join(", ")}</li>
          ) : (
            <li>Can&apos;t combine with other discounts</li>
          )}
          <li>Active from {startDate || "today"}</li>
          {hasEndDate && endDate && <li>Ends {endDate}</li>}
        </ul>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
