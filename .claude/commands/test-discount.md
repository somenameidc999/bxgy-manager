# Test Discount Creation

Use Playwright to test creating a new discount in the Shopify admin.

**Arguments:** `$ARGUMENTS` — pass as `<name> <class>` (e.g., `summer Product`)

## Steps

Parse `$ARGUMENTS` as: first token = discount name, second token = discount class (default `Product` if omitted).

Then run this loop using the Playwright MCP browser tools:

Phase 1:
#### Create the discount
1. Navigate to `https://admin.shopify.com/store/nate-ce/apps/bxyg-manager/app/discounts/new`
2. Take a screenshot to observe the current state
3. Fill in the discount name field with the provided name
4. Select the provided discount class
5. Click "Create Product" (or equivalent create/submit button)
6. Take a screenshot to observe the result
7. **If success** — report success and stop
8. **If error** — observe the error message, identify the relevant code, fix it, then restart the loop from step 1
  8a. If there is an info message says, `"No rule set found for this discount. This is unexpected — try refreshing or recreating the discount."` So actually this is worth address until it is solved. Solved means there are no errors or warnings that say unexpected or error Repeat until success is achieved.


Phase 2: 
#### Create the discount rule
1. Navigate to `https://admin.shopify.com/store/nate-ce/apps/bxyg-manager/app`
2. Click Manage on the row for the newest Discount
3. Click New Rule under Discount Rules section
4. Fill out the form using sample data that you create
5. Click Save
6. Observe the result
7. **If success** — report success and stop
8. **If error** — observe the error message, identify the relevant code, fix it, then restart the loop from step 1


Phase 3:
#### Edit the discount rule 
1. Navigate to `https://admin.shopify.com/store/nate-ce/apps/bxyg-manager/app`
2. Click Manage on the row for the newest Discount
3. Under Discount Rules, click Edit on the newest discount rule
4. Observe the result
5. Address any errors or unexpected results
6. Fill out the form and edit the rule. 
7. Observe the result
8. Address any errors or unexpected results
