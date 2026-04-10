import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useLoaderData, useFetcher, useNavigate } from "react-router";
import { useState, useRef, useEffect } from "react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  readDiscountWithConfig,
  writeDiscountConfig,
  defaultConfig,
} from "../utils/discount-config.server";
import type { Config, Rule, CombinesWith } from "../utils/discount-config.server";
import { updateDiscountName, deleteDiscount, deactivateDiscount, activateDiscount } from "../utils/discount.server";

const SAVE_BAR_ID = "discount-save-bar";

// ─── Loader ──────────────────────────────────────────────────────────────────

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const { id } = params;
  const discountNodeGid = `gid://shopify/DiscountNode/${id}`;

  const result = await readDiscountWithConfig(admin, discountNodeGid);

  const startsAtRaw = result?.startsAt ?? new Date().toISOString();
  const endsAtRaw = result?.endsAt ?? null;

  return {
    discount: {
      numericId: id,
      title: result?.title ?? "",
      status: result?.status ?? "UNKNOWN",
      startsAt: startsAtRaw.split("T")[0],
      endsAt: endsAtRaw ? endsAtRaw.split("T")[0] : null,
      combinesWith: result?.combinesWith ?? {
        orderDiscounts: false,
        productDiscounts: false,
        shippingDiscounts: false,
      },
      asyncUsageCount: result?.asyncUsageCount ?? 0,
    },
    config: result?.config ?? defaultConfig(),
  };
};

// ─── Action ──────────────────────────────────────────────────────────────────

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const discountAutomaticNodeGid = `gid://shopify/DiscountAutomaticNode/${params.id}`;
  const intent = formData.get("intent");

  if (intent === "delete") {
    try {
      await deleteDiscount(admin, discountAutomaticNodeGid);
      return { deleted: true };
    } catch (err) {
      return { error: String(err) };
    }
  }

  if (intent === "deactivate") {
    try {
      await deactivateDiscount(admin, discountAutomaticNodeGid);
      return { deactivated: true };
    } catch (err) {
      return { error: String(err) };
    }
  }

  if (intent === "activate") {
    try {
      await activateDiscount(admin, discountAutomaticNodeGid);
      return { activated: true };
    } catch (err) {
      return { error: String(err) };
    }
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Discount name is required." };

  const raw = formData.get("configJson");
  if (typeof raw !== "string" || !raw) return { error: "Missing config data." };

  let config: Config;
  try {
    config = JSON.parse(raw) as Config;
  } catch {
    return { error: "Invalid config data." };
  }

  if (
    typeof config !== "object" ||
    config === null ||
    typeof config.enabled !== "boolean" ||
    typeof config.discount_application_strategy !== "string" ||
    !Array.isArray(config.rules)
  ) {
    return { error: "Config shape is invalid." };
  }

  const startsAt = String(formData.get("startsAt") ?? "").trim();
  const endsAtRaw = String(formData.get("endsAt") ?? "").trim();
  const endsAt = endsAtRaw || null;

  const combinesWithRaw = formData.get("combinesWithJson");
  let combinesWith: CombinesWith = {
    orderDiscounts: false,
    productDiscounts: false,
    shippingDiscounts: false,
  };
  if (typeof combinesWithRaw === "string" && combinesWithRaw) {
    try {
      combinesWith = JSON.parse(combinesWithRaw) as CombinesWith;
    } catch {
      return { error: "Invalid combinesWith data." };
    }
  }

  // Convert YYYY-MM-DD dates to ISO strings for the API
  const startsAtIso = startsAt ? new Date(startsAt).toISOString() : undefined;
  const endsAtIso = endsAt ? new Date(endsAt).toISOString() : null;

  try {
    await updateDiscountName(admin, discountAutomaticNodeGid, name, {
      startsAt: startsAtIso,
      endsAt: endsAtIso,
      combinesWith,
    });
    await writeDiscountConfig(admin, discountAutomaticNodeGid, config);
    return { ok: true };
  } catch (err) {
    return { error: String(err) };
  }
};

// ─── Component ───────────────────────────────────────────────────────────────

export default function DiscountDetail() {
  const { discount, config: loaderConfig } = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const fetcher = useFetcher<{ ok?: boolean; error?: string; deleted?: boolean }>();
  const deleteFetcher = useFetcher<{ deleted?: boolean; error?: string }>();
  const deactivateFetcher = useFetcher<{ deactivated?: boolean; activated?: boolean; error?: string }>();

  const [config, setConfig] = useState<Config>(loaderConfig);
  const [startDate, setStartDate] = useState<string>(discount.startsAt ?? "");
  const [endDate, setEndDate] = useState<string>(discount.endsAt ?? "");
  const [hasEndDate, setHasEndDate] = useState<boolean>(discount.endsAt != null);
  const [combinesWith, setCombinesWith] = useState<CombinesWith>(discount.combinesWith);
  const [status, setStatus] = useState<string>(discount.status);
  const [eligibility, setEligibility] = useState<string>("all");

  const isDirty = useRef(false);
  const nameRef = useRef<HTMLInputElement | null>(null);

  // ── Dirty tracking ─────────────────────────────────────────────────────────

  function markDirty() {
    if (!isDirty.current) {
      isDirty.current = true;
      shopify.saveBar.show(SAVE_BAR_ID);
    }
  }

  function markClean() {
    isDirty.current = false;
    shopify.saveBar.hide(SAVE_BAR_ID);
  }

  // ── Toast feedback on save ─────────────────────────────────────────────────

  useEffect(() => {
    if (fetcher.data?.ok) {
      shopify.toast.show("Discount saved");
      markClean();
    }
  }, [fetcher.data]);

  // ── Navigate home after successful delete ──────────────────────────────────

  useEffect(() => {
    if (deleteFetcher.data?.deleted) {
      shopify.toast.show("Discount deleted");
      navigate("/app");
    }
  }, [deleteFetcher.data]);

  // ── Toast feedback on deactivate / activate ────────────────────────────────

  useEffect(() => {
    if (deactivateFetcher.data?.deactivated) {
      shopify.toast.show("Discount deactivated");
      setStatus("INACTIVE");
    } else if (deactivateFetcher.data?.activated) {
      shopify.toast.show("Discount activated");
      setStatus("ACTIVE");
    }
  }, [deactivateFetcher.data]);

  // ── State helpers ──────────────────────────────────────────────────────────

  function updateConfig(patch: Partial<Config>) {
    setConfig((prev) => ({ ...prev, ...patch }));
    markDirty();
  }

  function updateRule(ruleId: string, patch: Partial<Rule>) {
    setConfig((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)),
    }));
    markDirty();
  }

  function removeRule(ruleId: string) {
    setConfig((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== ruleId),
    }));
    markDirty();
  }

  function addRule() {
    const newRule: Rule = {
      id: crypto.randomUUID(),
      rule_type: "mix_match_cheapest",
      enabled: true,
      prerequisite_collections: [],
      prerequisite_min_quantity: null,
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
    setConfig((prev) => ({ ...prev, rules: [...prev.rules, newRule] }));
    markDirty();
  }

  function addTier(ruleId: string) {
    const rule = config.rules.find((r) => r.id === ruleId);
    if (!rule) return;
    updateRule(ruleId, {
      tiers_json: [...(rule.tiers_json ?? []), { min_qty: 1, discount_pct: 0 }],
    });
  }

  function removeTier(ruleId: string, index: number) {
    const rule = config.rules.find((r) => r.id === ruleId);
    if (!rule) return;
    updateRule(ruleId, {
      tiers_json: (rule.tiers_json ?? []).filter((_, i) => i !== index),
    });
  }

  function updateTier(
    ruleId: string,
    index: number,
    field: "min_qty" | "discount_pct",
    value: number
  ) {
    const rule = config.rules.find((r) => r.id === ruleId);
    if (!rule) return;
    updateRule(ruleId, {
      tiers_json: (rule.tiers_json ?? []).map((t, i) =>
        i === index ? { ...t, [field]: value } : t
      ),
    });
  }

  // ── Resource pickers ───────────────────────────────────────────────────────

  async function openCollectionPicker(
    ruleId: string,
    field: "prerequisite" | "target"
  ) {
    const currentRule = config.rules.find((r) => r.id === ruleId);
    if (!currentRule) return;

    const currentIds =
      field === "prerequisite"
        ? currentRule.prerequisite_collections
        : currentRule.target_collections;

    const result = await shopify.resourcePicker({
      type: "collection",
      multiple: true,
      selectionIds: currentIds.map((id) => ({ id })),
    });

    if (!result) return;

    const newIds = result.selection.map((r: { id: string }) => r.id);
    updateRule(
      ruleId,
      field === "prerequisite"
        ? { prerequisite_collections: newIds }
        : { target_collections: newIds }
    );
  }

  async function openProductPicker(
    ruleId: string,
    field: "prerequisite" | "target"
  ) {
    const currentRule = config.rules.find((r) => r.id === ruleId);
    if (!currentRule) return;

    const currentIds =
      field === "prerequisite"
        ? (currentRule.prerequisite_product_ids ?? [])
        : (currentRule.target_product_ids ?? []);

    const result = await shopify.resourcePicker({
      type: "product",
      multiple: true,
      selectionIds: currentIds.map((id) => ({ id })),
    });

    if (!result) return;

    const newIds = result.selection.map((r: { id: string }) => r.id);
    updateRule(
      ruleId,
      field === "prerequisite"
        ? { prerequisite_product_ids: newIds }
        : { target_product_ids: newIds }
    );
  }

  async function openVariantPicker(ruleId: string) {
    const currentRule = config.rules.find((r) => r.id === ruleId);
    if (!currentRule) return;

    const result = await shopify.resourcePicker({
      type: "variant",
      multiple: true,
      selectionIds: currentRule.target_variants.map((id) => ({ id })),
    });

    if (!result) return;

    const newIds = result.selection.map((r: { id: string }) => r.id);
    updateRule(ruleId, { target_variants: newIds });
  }

  // ── Save / Discard ─────────────────────────────────────────────────────────

  function handleSave() {
    const name = nameRef.current?.value ?? discount.title;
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
    setConfig(loaderConfig);
    setStartDate(discount.startsAt ?? "");
    setEndDate(discount.endsAt ?? "");
    setHasEndDate(discount.endsAt != null);
    setCombinesWith(discount.combinesWith);
    if (nameRef.current) nameRef.current.value = discount.title;
    markClean();
  }

  function handleConfirmDelete() {
    deleteFetcher.submit({ intent: "delete" }, { method: "POST" });
  }

  function handleConfirmDeactivate() {
    deactivateFetcher.submit({ intent: "deactivate" }, { method: "POST" });
  }

  function handleConfirmActivate() {
    deactivateFetcher.submit({ intent: "activate" }, { method: "POST" });
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  const title = discount.title || "Discount Detail";

  return (
    <>
      <ui-save-bar id={SAVE_BAR_ID}>
        <button
          variant="primary"
          onClick={handleSave}
          {...(fetcher.state === "submitting" ? { loading: true } : {})}
        >
          Save
        </button>
        <button onClick={handleDiscard}>Discard</button>
      </ui-save-bar>

      <s-page heading={title} inlineSize="large">
        <s-button
          slot="secondary-actions"
          commandFor="toggle-status-modal"
          command="--show"
          {...(deactivateFetcher.state === "submitting" ? { loading: true } : {})}
        >
          {status === "ACTIVE" ? "Deactivate" : "Activate"}
        </s-button>
        <s-button
          slot="secondary-actions"
          tone="critical"
          commandFor="delete-modal"
          command="--show"
          {...(deleteFetcher.state === "submitting" ? { loading: true } : {})}
        >
          Delete
        </s-button>

        <s-modal
          id="toggle-status-modal"
          heading={status === "ACTIVE" ? "Deactivate discount" : "Activate discount"}
          size="base"
        >
          <s-text>
            {status === "ACTIVE"
              ? `Are you sure you want to deactivate "${discount.title}"? You can reactivate it later.`
              : `Are you sure you want to activate "${discount.title}"?`}
          </s-text>
          <s-button
            slot="primary-action"
            variant="primary"
            commandFor="toggle-status-modal"
            command="--hide"
            onClick={status === "ACTIVE" ? handleConfirmDeactivate : handleConfirmActivate}
          >
            {status === "ACTIVE" ? "Deactivate" : "Activate"}
          </s-button>
          <s-button
            slot="secondary-actions"
            variant="secondary"
            commandFor="toggle-status-modal"
            command="--hide"
          >
            Cancel
          </s-button>
        </s-modal>

        <s-modal id="delete-modal" heading="Delete discount" size="base">
          <s-text>
            Are you sure you want to delete &ldquo;{discount.title}&rdquo;? This
            cannot be undone.
          </s-text>
          <s-button
            slot="primary-action"
            variant="primary"
            tone="critical"
            commandFor="delete-modal"
            command="--hide"
            onClick={handleConfirmDelete}
          >
            Delete
          </s-button>
          <s-button
            slot="secondary-actions"
            variant="secondary"
            commandFor="delete-modal"
            command="--hide"
          >
            Cancel
          </s-button>
        </s-modal>

        {fetcher.data?.error && (
          <s-banner tone="critical">{fetcher.data.error}</s-banner>
        )}
        {deleteFetcher.data?.error && (
          <s-banner tone="critical">{deleteFetcher.data.error}</s-banner>
        )}
        {deactivateFetcher.data?.error && (
          <s-banner tone="critical">{deactivateFetcher.data.error}</s-banner>
        )}

        {/* Two-column layout */}
        <s-stack direction="@container (min-inline-size: 768px) inline" gap="base" alignItems="start">
          {/* LEFT COLUMN */}
          <div style={{ flex: 1, minWidth: 0 }}>
          <s-stack direction="block" gap="base">

            {/* Section: Discount */}
            <s-section heading="Discount">
              <s-stack direction="block" gap="base">
                <s-text-field
                  label="Title"
                  name="name"
                  defaultValue={discount.title}
                  ref={nameRef}
                  onInput={markDirty}
                />
                <s-paragraph tone="neutral">
                  Customers will see this in their cart and at checkout.
                </s-paragraph>
              </s-stack>
            </s-section>

            {/* Section: Configuration */}
            <s-section heading="Configuration">
              <s-stack direction="block" gap="base">
                <s-select
                  label="Application strategy"
                  value={config.discount_application_strategy}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                    updateConfig({ discount_application_strategy: e.target.value })
                  }
                >
                  <s-option value="FIRST">First match</s-option>
                  <s-option value="ALL">All matches</s-option>
                  <s-option value="MAXIMUM">Maximum discount</s-option>
                </s-select>
              </s-stack>
            </s-section>

            {/* Section: Rules */}
            <s-section heading="Rules">
              <s-stack direction="block" gap="base">
                {config.rules.length === 0 && (
                  <s-paragraph color="subdued">
                    No rules yet. Add a rule to define how this discount applies.
                  </s-paragraph>
                )}

                {config.rules.map((rule, index) => (
                  <RuleCard
                    key={rule.id}
                    rule={rule}
                    index={index}
                    updateRule={updateRule}
                    removeRule={removeRule}
                    addTier={addTier}
                    removeTier={removeTier}
                    updateTier={updateTier}
                    openCollectionPicker={openCollectionPicker}
                    openProductPicker={openProductPicker}
                    openVariantPicker={openVariantPicker}
                  />
                ))}

                <s-button variant="secondary" onClick={addRule}>
                  Add rule
                </s-button>
              </s-stack>
            </s-section>

            {/* Section: Active dates */}
            <s-section heading="Active dates">
              <s-stack direction="block" gap="base">
                <DateField
                  label="Start date"
                  value={startDate}
                  onChange={(v) => { setStartDate(v); markDirty(); }}
                />
                <s-checkbox
                  label="Set end date"
                  checked={hasEndDate || undefined}
                  onChange={(e: Event) => { setHasEndDate((e.target as HTMLInputElement).checked); markDirty(); }}
                />
                {hasEndDate && (
                  <DateField
                    label="End date"
                    value={endDate}
                    onChange={(v) => { setEndDate(v); markDirty(); }}
                  />
                )}
              </s-stack>
            </s-section>

            {/* Section: Combinations */}
            <s-section heading="Combinations">
              <s-stack direction="block" gap="base">
                <s-paragraph tone="neutral">
                  This discount can be combined with:
                </s-paragraph>
                <CheckboxField
                  label="Product discounts"
                  checked={combinesWith.productDiscounts}
                  onChange={(v) => {
                    setCombinesWith((prev) => ({ ...prev, productDiscounts: v }));
                    markDirty();
                  }}
                />
                <CheckboxField
                  label="Order discounts"
                  checked={combinesWith.orderDiscounts}
                  onChange={(v) => {
                    setCombinesWith((prev) => ({ ...prev, orderDiscounts: v }));
                    markDirty();
                  }}
                />
                <CheckboxField
                  label="Shipping discounts"
                  checked={combinesWith.shippingDiscounts}
                  onChange={(v) => {
                    setCombinesWith((prev) => ({ ...prev, shippingDiscounts: v }));
                    markDirty();
                  }}
                />
              </s-stack>
            </s-section>

            {/* Section: Eligibility */}
            <s-section heading="Eligibility">
              <s-stack direction="block" gap="base">
                <s-paragraph tone="neutral">Available on all sales channels</s-paragraph>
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
            <DiscountSidebar
              title={title}
              status={status}
              config={config}
              usageCount={discount.asyncUsageCount ?? 0}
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

function DiscountSidebar({
  title,
  status,
  config,
  usageCount,
}: {
  title: string;
  status: string;
  config: Config;
  usageCount: number;
}) {
  const isActive = status === "ACTIVE";
  const ruleTypeLabels = config.rules.map(
    (r) => RULE_TYPE_LABELS[r.rule_type] ?? r.rule_type
  );

  const badgeStyle: React.CSSProperties = {
    display: "inline-block",
    padding: "2px 10px",
    borderRadius: "12px",
    fontSize: "12px",
    fontWeight: 600,
    backgroundColor: isActive ? "#e3f1df" : "#f4f6f8",
    color: isActive ? "#108043" : "#637381",
  };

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
      {/* Name + status */}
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
            {title}
          </span>
          <span style={badgeStyle}>
            {isActive ? "Active" : status === "EXPIRED" ? "Expired" : "Inactive"}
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
          {ruleTypeLabels.length === 0 ? (
            <li style={{ color: "#637381" }}>No rules configured</li>
          ) : (
            ruleTypeLabels.map((label, i) => <li key={i}>{label}</li>)
          )}
          <li>Can't combine with other discounts</li>
          <li>Active from today</li>
        </ul>
      </div>

      {/* Performance */}
      <div style={sectionStyle}>
        <h3 style={headingStyle}>Performance</h3>
        <ul
          style={{
            margin: "0 0 8px 0",
            padding: "0 0 0 16px",
            fontSize: "13px",
            color: "#202223",
          }}
        >
          <li>{usageCount} used</li>
        </ul>
      </div>
    </div>
  );
}

// ─── RuleCard subcomponent ────────────────────────────────────────────────────

type RuleCardProps = {
  rule: Rule;
  index: number;
  updateRule: (ruleId: string, patch: Partial<Rule>) => void;
  removeRule: (ruleId: string) => void;
  addTier: (ruleId: string) => void;
  removeTier: (ruleId: string, index: number) => void;
  updateTier: (
    ruleId: string,
    index: number,
    field: "min_qty" | "discount_pct",
    value: number
  ) => void;
  openCollectionPicker: (
    ruleId: string,
    field: "prerequisite" | "target"
  ) => void;
  openProductPicker: (
    ruleId: string,
    field: "prerequisite" | "target"
  ) => void;
  openVariantPicker: (ruleId: string) => void;
};

function RuleCard({
  rule,
  index,
  updateRule,
  removeRule,
  addTier,
  removeTier,
  updateTier,
  openCollectionPicker,
  openProductPicker,
  openVariantPicker,
}: RuleCardProps) {
  const isMixMatch = rule.rule_type === "mix_match_cheapest";
  const isCross = rule.rule_type === "cross_category";
  const isTiered = rule.rule_type === "tiered";
  const label = RULE_TYPE_LABELS[rule.rule_type] ?? rule.rule_type;

  return (
    <s-section heading={`Rule ${index + 1}: ${label}`}>
      <s-stack direction="block" gap="base">

        {/* Rule identity */}
        <s-grid gridTemplateColumns="1fr auto" alignItems="center" gap="base">
          <s-select
            label="Rule type"
            value={rule.rule_type}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
              updateRule(rule.id, { rule_type: e.target.value })
            }
          >
            <s-option value="mix_match_cheapest">
              Mix &amp; Match (cheapest free)
            </s-option>
            <s-option value="cross_category">Cross Category</s-option>
            <s-option value="tiered">Tiered Volume</s-option>
          </s-select>
          <s-toggle
            label="Enabled"
            checked={rule.enabled}
            onChange={() => updateRule(rule.id, { enabled: !rule.enabled })}
          />
        </s-grid>

        <s-number-field
          label="Priority"
          value={rule.priority ?? 0}
          min={0}
          step={1}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            updateRule(rule.id, { priority: Number(e.target.value) })
          }
        />

        {/* Prerequisites group */}
        <s-stack direction="block" gap="small">
          <s-heading>Prerequisites</s-heading>
          <s-paragraph color="subdued">
            Conditions the cart must meet to trigger this rule.
          </s-paragraph>
          <s-button
            variant="secondary"
            onClick={() => openCollectionPicker(rule.id, "prerequisite")}
          >
            Select collections ({rule.prerequisite_collections.length} selected)
          </s-button>
          <s-number-field
            label="Minimum quantity"
            value={rule.prerequisite_min_quantity ?? undefined}
            min={1}
            step={1}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              updateRule(rule.id, {
                prerequisite_min_quantity:
                  e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
        </s-stack>

        {/* Targets group */}
        {(isMixMatch || isCross || isTiered) && (
          <s-stack direction="block" gap="small">
            <s-heading>Targets</s-heading>
            <s-paragraph color="subdued">
              {isMixMatch
                ? "The cheapest matching item gets the discount. If left empty, the cheapest prerequisite item is used."
                : "Products or variants that receive the discount."}
            </s-paragraph>
            <s-button
              variant="secondary"
              onClick={() => openCollectionPicker(rule.id, "target")}
            >
              Select collections ({rule.target_collections.length} selected)
            </s-button>
            {(isMixMatch || isCross) && (
              <s-button
                variant="secondary"
                onClick={() => openProductPicker(rule.id, "target")}
              >
                Select products ({(rule.target_product_ids ?? []).length} selected)
              </s-button>
            )}
            {isCross && (
              <s-button
                variant="secondary"
                onClick={() => openVariantPicker(rule.id)}
              >
                Select variants ({rule.target_variants.length} selected)
              </s-button>
            )}
          </s-stack>
        )}

        {/* Discount group */}
        {!isTiered && (
          <s-stack direction="block" gap="small">
            <s-heading>Discount</s-heading>
            <s-paragraph color="subdued">
              How much to discount the target item.
            </s-paragraph>
            <s-select
              label="Discount type"
              value={rule.discount_type ?? "free"}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                updateRule(rule.id, { discount_type: e.target.value })
              }
            >
              <s-option value="free">Free (100%)</s-option>
              <s-option value="percentage">Percentage</s-option>
              <s-option value="fixed">Fixed amount</s-option>
            </s-select>
            {rule.discount_type && rule.discount_type !== "free" && (
              <s-number-field
                label="Discount value"
                value={rule.discount_value ?? undefined}
                min={0}
                step={rule.discount_type === "fixed" ? 0.01 : 1}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  updateRule(rule.id, {
                    discount_value:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            )}
          </s-stack>
        )}

        {/* Tiers group */}
        {isTiered && (
          <s-stack direction="block" gap="small">
            <s-heading>Tiers</s-heading>
            <s-paragraph color="subdued">
              Define quantity thresholds and the discount percentage applied at
              each level.
            </s-paragraph>
            {(rule.tiers_json ?? []).map((tier, i) => (
              <s-grid
                gridTemplateColumns="1fr 1fr auto"
                alignItems="end"
                gap="small"
                key={i}
              >
                <s-text-field
                  label="Min quantity"
                  type="number"
                  value={String(tier.min_qty)}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateTier(rule.id, i, "min_qty", Number(e.target.value))
                  }
                />
                <s-text-field
                  label="Discount %"
                  type="number"
                  value={String(tier.discount_pct)}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateTier(
                      rule.id,
                      i,
                      "discount_pct",
                      Number(e.target.value)
                    )
                  }
                />
                <s-button
                  variant="tertiary"
                  tone="critical"
                  onClick={() => removeTier(rule.id, i)}
                >
                  Remove
                </s-button>
              </s-grid>
            ))}
            <s-button variant="secondary" onClick={() => addTier(rule.id)}>
              Add tier
            </s-button>
          </s-stack>
        )}

        {/* Destructive row */}
        <s-grid gridTemplateColumns="1fr auto" alignItems="center" gap="base">
          <s-box>
            <s-paragraph color="subdued">
              Remove this rule. Changes take effect when you save.
            </s-paragraph>
          </s-box>
          <s-button tone="critical" onClick={() => removeRule(rule.id)}>
            Remove rule
          </s-button>
        </s-grid>

      </s-stack>
    </s-section>
  );
}

// ─── Headers ─────────────────────────────────────────────────────────────────

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
