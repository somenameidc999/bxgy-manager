import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";

const CREATE_DISCOUNT = `#graphql
  mutation CreateDiscount($discount: DiscountAutomaticAppInput!) {
    discountAutomaticAppCreate(automaticAppDiscount: $discount) {
      automaticAppDiscount {
        discountId
      }
      userErrors { field message code }
    }
  }
`;

const UPDATE_DISCOUNT_NAME = `#graphql
  mutation UpdateDiscountName($id: ID!, $discount: DiscountAutomaticAppInput!) {
    discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $discount) {
      automaticAppDiscount {
        discountId
      }
      userErrors { field message code }
    }
  }
`;

const FETCH_SHOPIFY_FUNCTIONS = `#graphql
  query FetchShopifyFunctions {
    shopifyFunctions(first: 25) {
      nodes {
        id
        handle
        title
      }
    }
  }
`;

const DELETE_DISCOUNT = `#graphql
  mutation DeleteDiscount($id: ID!) {
    discountAutomaticDelete(id: $id) {
      deletedAutomaticDiscountId
      userErrors { field message code }
    }
  }
`;

const DEACTIVATE_DISCOUNT = `#graphql
  mutation DeactivateDiscount($id: ID!) {
    discountAutomaticDeactivate(id: $id) {
      automaticDiscountNode {
        id
      }
      userErrors { field message code }
    }
  }
`;

const ACTIVATE_DISCOUNT = `#graphql
  mutation ActivateDiscount($id: ID!) {
    discountAutomaticActivate(id: $id) {
      automaticDiscountNode {
        id
      }
      userErrors { field message code }
    }
  }
`;

const FETCH_DISCOUNT = `#graphql
  query FetchDiscount($id: ID!) {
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

export type DiscountClass = "PRODUCT" | "ORDER";

type CreateDiscountOptions = {
  startsAt?: string;
  endsAt?: string | null;
  combinesWith?: {
    orderDiscounts: boolean;
    productDiscounts: boolean;
    shippingDiscounts: boolean;
  };
};

export async function createBxgyDiscount(
  admin: AdminApiContext,
  name: string,
  functionId: string,
  discountClass: DiscountClass,
  options?: CreateDiscountOptions
): Promise<string> {
  const response = await admin.graphql(CREATE_DISCOUNT, {
    variables: {
      discount: {
        title: name,
        functionId,
        startsAt: options?.startsAt ?? new Date().toISOString(),
        ...(options?.endsAt !== undefined ? { endsAt: options.endsAt } : {}),
        tags: ["bxgy-manager"],
        discountClasses: [discountClass],
        combinesWith: options?.combinesWith ?? {
          orderDiscounts: true,
          productDiscounts: false,
          shippingDiscounts: true,
        },
      },
    },
  });

  const data = await response.json();
  const errors = data.data?.discountAutomaticAppCreate?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(`Failed to create BXGY discount: ${JSON.stringify(errors)}`);
  }

  return data.data.discountAutomaticAppCreate.automaticAppDiscount.discountId;
}

type UpdateDiscountExtra = {
  startsAt?: string;
  endsAt?: string | null;
  combinesWith?: {
    orderDiscounts: boolean;
    productDiscounts: boolean;
    shippingDiscounts: boolean;
  };
};

export async function updateDiscountName(
  admin: AdminApiContext,
  discountGid: string,
  name: string,
  extra?: UpdateDiscountExtra
): Promise<void> {
  const discountInput: Record<string, unknown> = { title: name };

  if (extra) {
    if (extra.startsAt !== undefined) discountInput.startsAt = extra.startsAt;
    // explicitly include endsAt even if null, to allow clearing the end date
    if ("endsAt" in extra) discountInput.endsAt = extra.endsAt ?? null;
    if (extra.combinesWith !== undefined) discountInput.combinesWith = extra.combinesWith;
  }

  const response = await admin.graphql(UPDATE_DISCOUNT_NAME, {
    variables: {
      id: discountGid,
      discount: discountInput,
    },
  });

  const data = await response.json();
  const errors = data.data?.discountAutomaticAppUpdate?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(`Failed to update discount name: ${JSON.stringify(errors)}`);
  }
}

export async function fetchFunctionId(
  admin: AdminApiContext
): Promise<string | null> {
  const response = await admin.graphql(FETCH_SHOPIFY_FUNCTIONS);
  const data = await response.json();
  const nodes = data.data?.shopifyFunctions?.nodes ?? [];
  const found = nodes.find(
    (fn: { id: string; handle: string; title: string }) => fn.handle === "bxgy"
  );
  return found?.id ?? null;
}

export async function deleteDiscount(
  admin: AdminApiContext,
  discountAutomaticNodeGid: string
): Promise<void> {
  const response = await admin.graphql(DELETE_DISCOUNT, {
    variables: { id: discountAutomaticNodeGid },
  });

  const data = await response.json();
  const errors = data.data?.discountAutomaticDelete?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(`Failed to delete discount: ${JSON.stringify(errors)}`);
  }
}

export async function deactivateDiscount(
  admin: AdminApiContext,
  discountAutomaticNodeGid: string
): Promise<void> {
  const response = await admin.graphql(DEACTIVATE_DISCOUNT, {
    variables: { id: discountAutomaticNodeGid },
  });

  const data = await response.json();
  const errors = data.data?.discountAutomaticDeactivate?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(`Failed to deactivate discount: ${JSON.stringify(errors)}`);
  }
}

export async function activateDiscount(
  admin: AdminApiContext,
  discountAutomaticNodeGid: string
): Promise<void> {
  const response = await admin.graphql(ACTIVATE_DISCOUNT, {
    variables: { id: discountAutomaticNodeGid },
  });

  const data = await response.json();
  const errors = data.data?.discountAutomaticActivate?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(`Failed to activate discount: ${JSON.stringify(errors)}`);
  }
}

export async function fetchDiscount(
  admin: AdminApiContext,
  discountGid: string
): Promise<{ title: string; status: string } | null> {
  const response = await admin.graphql(FETCH_DISCOUNT, {
    variables: { id: discountGid },
  });

  const data = await response.json();
  const discount = data.data?.discountNode?.discount;
  if (!discount) return null;

  return {
    title: discount.title,
    status: discount.status,
  };
}
