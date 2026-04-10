import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";

export type Tier = {
  min_qty: number;
  discount_pct: number;
};

export type Rule = {
  id: string;
  rule_type: string;
  enabled: boolean;
  prerequisite_collections: string[];
  prerequisite_min_quantity: number | null;
  prerequisite_variants: string[];
  target_collections: string[];
  target_variants: string[];
  discount_type: string | null;
  discount_value: number | null;
  tiers_json: Tier[] | null;
  target_selection: string | null;
  priority: number | null;
  prerequisite_product_ids: string[];
  target_product_ids: string[];
  target_quantity: number | null;
  purchase_type: "ONE_TIME" | "SUBSCRIPTION" | "BOTH" | null;
};

export type Config = {
  enabled: boolean;
  discount_application_strategy: string;
  rules: Rule[];
};

export function defaultConfig(): Config {
  return {
    enabled: false,
    discount_application_strategy: "FIRST",
    rules: [],
  };
}

const DISCOUNT_WITH_CONFIG_QUERY = `#graphql
  query DiscountWithConfig($id: ID!) {
    discountNode(id: $id) {
      discount {
        ... on DiscountAutomaticApp {
          title
          status
          startsAt
          endsAt
          combinesWith {
            orderDiscounts
            productDiscounts
            shippingDiscounts
          }
          asyncUsageCount
        }
      }
      metafield(namespace: "bxgy", key: "config") {
        value
      }
    }
  }
`;

const DISCOUNT_INFO_QUERY = `#graphql
  query DiscountInfo($id: ID!) {
    discountNode(id: $id) {
      discount {
        ... on DiscountAutomaticApp {
          title
          status
        }
      }
    }
  }
`;

const METAFIELDS_SET_MUTATION = `#graphql
  mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        key
        namespace
        value
      }
      userErrors { field message code }
    }
  }
`;

export type CombinesWith = {
  orderDiscounts: boolean;
  productDiscounts: boolean;
  shippingDiscounts: boolean;
};

export type DiscountWithConfigResult = {
  title: string;
  status: string;
  config: Config | null;
  startsAt: string;
  endsAt: string | null;
  combinesWith: CombinesWith;
  asyncUsageCount: number;
};

export async function readDiscountWithConfig(
  admin: AdminApiContext,
  discountNodeGid: string
): Promise<DiscountWithConfigResult | null> {
  const response = await admin.graphql(DISCOUNT_WITH_CONFIG_QUERY, {
    variables: { id: discountNodeGid },
  });

  const data = await response.json();
  const node = data.data?.discountNode;
  if (!node) return null;

  const discount = node.discount;
  if (!discount?.title) return null;

  const metafieldValue = node.metafield?.value ?? null;
  const config: Config | null = metafieldValue
    ? (JSON.parse(metafieldValue) as Config)
    : null;

  return {
    title: discount.title as string,
    status: discount.status as string,
    config,
    startsAt: discount.startsAt as string,
    endsAt: (discount.endsAt as string | null) ?? null,
    combinesWith: (discount.combinesWith as CombinesWith) ?? {
      orderDiscounts: false,
      productDiscounts: false,
      shippingDiscounts: false,
    },
    asyncUsageCount: (discount.asyncUsageCount as number) ?? 0,
  };
}

export async function writeDiscountConfig(
  admin: AdminApiContext,
  discountAutomaticNodeGid: string,
  config: Config
): Promise<void> {
  const response = await admin.graphql(METAFIELDS_SET_MUTATION, {
    variables: {
      metafields: [
        {
          ownerId: discountAutomaticNodeGid,
          namespace: "bxgy",
          key: "config",
          type: "json",
          value: JSON.stringify(config),
        },
      ],
    },
  });

  const data = await response.json();
  const errors = data.data?.metafieldsSet?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(
      `Failed to write discount config metafield: ${JSON.stringify(errors)}`
    );
  }
}

export async function fetchDiscountInfo(
  admin: AdminApiContext,
  discountNodeGid: string
): Promise<{ title: string; status: string } | null> {
  const response = await admin.graphql(DISCOUNT_INFO_QUERY, {
    variables: { id: discountNodeGid },
  });

  const data = await response.json();
  const discount = data.data?.discountNode?.discount;
  if (!discount?.title) return null;

  return {
    title: discount.title as string,
    status: discount.status as string,
  };
}

const LIST_BXGY_DISCOUNTS = `#graphql
  query ListBxgyDiscounts($first: Int!, $after: String) {
    discountNodes(first: $first, after: $after, query: "tag:bxgy-manager") {
      nodes {
        id
        discount {
          ... on DiscountAutomaticApp {
            title
            status
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export type DiscountListItem = {
  numericId: string;
  title: string;
  status: string;
};

export async function listBxgyDiscounts(
  admin: AdminApiContext
): Promise<DiscountListItem[]> {
  const items: DiscountListItem[] = [];
  let after: string | null = null;

  do {
    const response = await admin.graphql(LIST_BXGY_DISCOUNTS, {
      variables: { first: 50, ...(after ? { after } : {}) },
    });
    const data = await response.json();
    const connection = data.data?.discountNodes;
    const nodes = connection?.nodes ?? [];

    for (const node of nodes) {
      const d = node.discount;
      // Only include DiscountAutomaticApp nodes (others will have no title/status)
      if (!d?.title) continue;
      items.push({
        numericId: node.id.split("/").pop()!,
        title: d.title,
        status: d.status,
      });
    }

    after = connection?.pageInfo?.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (after !== null);

  return items;
}
