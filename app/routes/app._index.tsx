import type {
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useLoaderData, useNavigate } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  listBxgyDiscounts,
  type DiscountListItem,
} from "../utils/discount-config.server";

type LoaderData = {
  discounts: DiscountListItem[];
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const discounts = await listBxgyDiscounts(admin);
  return { discounts } satisfies LoaderData;
};

export default function Index() {
  const { discounts } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const isEmpty = discounts.length === 0;

  return (
    <s-page heading="BXGY Manager">
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={() => navigate("/app/discounts/new")}
      >
        New Discount
      </s-button>

      {isEmpty ? (
        <s-section accessibilityLabel="No discounts yet">
          <s-grid gap="base" justifyItems="center" paddingBlock="large-400">
            <s-grid justifyItems="center" gap="small">
              <s-heading>Create your first BXGY discount</s-heading>
              <s-paragraph>
                Set up Buy X Get Y rules to reward customers automatically at
                checkout.
              </s-paragraph>
            </s-grid>
            <s-button onClick={() => navigate("/app/discounts/new")}>
              New Discount
            </s-button>
          </s-grid>
        </s-section>
      ) : (
        <s-section padding="none" accessibilityLabel="BXGY Discounts">
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Name</s-table-header>
              <s-table-header listSlot="secondary">Status</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {discounts.map((discount) => (
                <s-table-row
                  key={discount.numericId}
                  clickDelegate
                  href={`/app/discounts/${encodeURIComponent(discount.numericId)}`}
                >
                  <s-table-cell>
                    <s-link
                      href={`/app/discounts/${encodeURIComponent(discount.numericId)}`}
                    >
                      {discount.title}
                    </s-link>
                  </s-table-cell>
                  <s-table-cell>
                    <s-badge
                      tone={discount.status === "ACTIVE" ? "success" : "neutral"}
                    >
                      {discount.status === "ACTIVE" ? "Active" : discount.status}
                    </s-badge>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      )}

      <s-stack alignItems="center">
        <s-text>
          Learn more about{" "}
          <s-link
            href="https://help.shopify.com/manual/discounts"
            target="_blank"
          >
            Shopify discounts
          </s-link>
          .
        </s-text>
      </s-stack>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
