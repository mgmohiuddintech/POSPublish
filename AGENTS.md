<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- All backend access goes through `src/integrations/beanz/` (`posApi`); routes and components never call `fetch` or read `import.meta.env` themselves. Why: one place to wire the real API contract.
- `contract.ts` holds endpoints/session; `live.ts` mapping; `client.ts` HTTP; `demo.ts` samples. Why: keep the later contract out of UI code.
- `resolveDemoReason` selects POS data; Supabase owns auth outside preview; never use samples after an error. Why: real failures need real errors.
- App tables/functions use `pos` via `.schema("pos")` and `pos-database.ts`. Why: user-required schema; generated types cover public only.
- Auth admin uses `beanz-auth.functions.ts` / `supabase-admin.server.ts` after caller role checks. Why: service role stays server-only.
- Sessions and Supabase auth are memory-only. Why: no persisted POS records/tokens; every reload requires sign-in.
- Each flow screen calls `useFlowGuard(path)`; `resolveStage` in `src/session/flow.ts` is the only place that decides which screen a user belongs on. Why: guards stay consistent across Login, Company, Branch and POS.
- The open order and its Customer Details prompt state live in `CurrentOrderProvider`, keyed by user, company and branch; other POS state stays in `PosWorkspace`. Why: screen changes keep the order, while user, company or branch changes clear it, all in memory only.
- `.env.development` turns preview mode on for the dev server; a build with no POS backend connection runs on sample data without an API/Demo popup. Why: the user wants direct sign-in and rejected the announcement.
- Screens that need a signed-in user with company and branch (POS, Users) call `useFlowGuard("/pos")`; signed-out screens (Login, Signup) call `useFlowGuard("/login")`. Role checks (`company.role`) are added on top in the route. Why: `resolveStage` stays the single source for the flow.
- Field rules for signup and user creation live in `src/signup/validation.ts`, not in route files. Why: one tested rule set.
- The cart is an `OrderDraft` (`src/pos/cart.ts`); holding sends the whole draft through `posApi.holdOrder`, and the cart is cleared only in that mutation's `onSuccess`. Why: new cart fields are held automatically and a failed hold never loses an order.
- System settings are a `SystemSettings` object read and saved per branch through `posApi.getSettings` / `saveSettings`; `src/pos/settings.ts` holds the defaults, currency list, `formatMoney` and `menuGroups`, and `PosWorkspace` passes `currency` down as a prop. Why: one saved setting.
- Stock in/out go through `posApi` stock calls returning a `StockTransaction`; rules in `src/pos/stock.ts`; forms empty only in `onSuccess`. Why: every stock change is a server transaction.
- Customer display is a React portal into an owned blank window, or in a mobile app an in-memory `customerDisplay.update` push (`native-display.ts`); no storage, and it closes or hides on workspace unmount. Why: nothing persisted.
- Installability is manifest-only; no service worker unless asked. Why: stale previews.
- NFC reading lives in `src/pos/nfc.ts` (card number only); the customer comes from `posApi.findCustomerByCard`, passed into `CustomerDialog` as `findByCard`. Why: the mapping is the backend's.
- `OrderCustomer` carries the customer's `discountPercent` and `card`; `OrderDraft.discount` and `customerDiscountApplied` the discounts in use; only `orderTotals(lines, pricing)` (`src/pos/order.ts`, `pricing` from `cartPricing`) applies offers and discounts. Why: held and resumed with the order, and every total agrees.
- Order discounts are `DiscountOption` records from `posApi.listDiscountOptions`; the UI offers them as buttons and has no field for typing a discount value. Why: the user wants every discount defined by the backend.
- Outside preview, menu, stock, held orders, tables and customers are `pos` tables: `supabase-catalog.ts` reads (RLS); writes via `beanz-catalog.functions.ts` / `supabase-catalog.server.ts`; rules in `src/pos/catalog.ts`. Why: user moved this data to Supabase.
- The on-screen keyboard is `TouchKeyboard` (`touch-keyboard.tsx`): automatic when `SystemSettings.keyboard` is `"touch"`, else from the search keyboard button; keys never take focus, the owning field applies each key with `inputMode="none"`. Why: one keyboard, never under the device keyboard.
- The order's table rides on `OrderCustomer.table` (from `posApi.listTables`), and takeaway on `OrderCustomer.takeaway`; `cleanCustomer` removes the table for takeaway. Screen preferences are `SystemSettings` fields. Why: order service details survive hold/resume, and no preference is kept in browser storage.
- Offline sales: with no connection, checkout prices on the till, keeps the sale via `offline-queue.ts` (web `src/pos/`, phone `expo/lib/pos/`) under the checkout's request id, and sends it through `posApi.syncOfflineSale` / `pos.sync`; the server (`recordOfflineSale`, rules in `src/pos/offline.ts`) saves the till's figures once. Why: money already taken is recorded as sold, once.
- Checkout: `posApi.checkout`; the server re-prices and refuses a total the cashier did not see. Rules: `src/pos/checkout.ts`. Why: money is decided server-side.
- Printing: `print-helper.ts` = Windows; `native-printing.ts` = mobile app bridges (`tools/android-printer-bridge.md`; on-device choices); `printers.ts` = browser. Web addresses open pages, not jobs. Preview off: direct only. Images: 2 MB/job, five 1 MB files, SVG → PNG. Why: no guessed protocols.
- Order gestures: `SwipeOrderItem` / `isRemoveSwipe`. Why: consistent updates.
- Branch rules: `src/pos/branches.ts`; visibility via `pos.user_branches`; new branches only via `pos.create_branch_with_license`. Why: one key per branch, claimed atomically.
- System admin = `pos.user_roles` global role, checked by `requireSystemAdmin`; Danger Zone (`/system`) deletes only via `pos.system_*` functions. Why: one audited path.
- Returns: `returnAmounts` (`src/pos/returns.ts`) → `pos.record_return`. Why: one refund rule.
- Screen access: `mayOpen` (`src/pos/permissions.ts`), server `requireScreen`. Why: one rule.
- System name/logo/theme and Web Sale (`webSaleOn`; off: `WebDashboard`; website-only `requireWebSale`) come from `useBranding()`. Why: one record.
- Phone data comes through the `pos.*` routes under `src/routes/api/public/` (schemas in `src/lib/api-schemas/pos.ts`, reads in `phone-api.server.ts`, writes through the website's own `*.server.ts` helpers), never direct Supabase calls from `expo/`. Why: installed builds keep working when the database changes, and both apps share one set of server rules.
- Phone sales need an approved device (`pos.devices`, `supabase-devices.server.ts`, `src/pos/devices.ts`, `expo/lib/pos/device.ts`), enforced in `pos.checkout` / `pos.sync`. Why: the server decides who sells.
- Shifts: one open `pos.shifts` row per cashier and branch, and per till device; `supabase-shifts.server.ts` owns them, `checkout` calls `requireOpenShift`; rules `src/pos/shifts.ts`, copied in `expo/lib/pos/shift.ts`. Codes: `src/pos/totp.ts`, website only. A handover opens with its exact `handedCash`; only `correctHandover` changes it. Managers never sell (`maySell`); any open shift but your own is force closed (`mayForceClose`, app Open shifts via `openShifts`); `forceOffered` only marks refusal requests. Why: the server decides who sells and who took the cash.
- Pharmacy (`isPharmacy`) sells from a code box; rules `src/pos/lookup.ts`, copied in `expo/lib/pos/lookup.ts`; `OrderLine.packs` is saved to `retail_items.packs`. Why: one rule for both tills.
- Item and stock lists are read via `allRows`. Why: 1,000-row cap.
- Prices: `branchPrice` (`src/pos/price-lists.ts`) + `primaryPrices` decide a branch's price in menu reads and `checkout`. Why: one rule.
- Variants: one `pos.products` row per choice; `menuTiles` (`src/pos/variants.ts`, copied in `expo/lib/pos/`) folds them into one till button. Why: prices and stock stay per item.
- Website dropdowns are `SelectField` / `SearchSelect` (`search-select.tsx`, a hidden real `<select>` plus a search box); never a bare `<select>`. Why: the user wants every dropdown searchable.
- Purchases: rules `src/pos/purchases.ts` (copied in `expo/lib/pos/`); lines are `pos.raw_materials`, never products; `supabase-purchases.server.ts` → `pos.record_material_purchase` takes cash from the chosen open shifts (`purchase` rows of `pos.shift_totals`) and changes no stock; a later payment goes through `pos.pay_purchase`. Bill files: private `purchase-attachments` bucket + `pos.purchase_attachments`, written and signed only by that server helper. Why: bought materials are not sold items; one total, one atomic save.
