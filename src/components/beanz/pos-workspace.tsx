import { findItems, isPharmacy, oneFound, packDetails, packExpired, type Pack } from "@/pos/lookup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { Clock } from "lucide-react";
import {
  ArrowLeft,
  CircleAlert,
  Eye,
  Keyboard,
  PackageSearch,
  PauseCircle,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  WifiOff,
  X,
} from "lucide-react";
import { useMemo, useRef, useState, type CSSProperties } from "react";

import { CheckoutDialog } from "@/components/beanz/checkout-dialog";
import { CustomerDialog } from "@/components/beanz/customer-dialog";
import { SaleReceiptDialog } from "@/components/beanz/sale-receipt-dialog";
import { ShiftDialog, type ShiftStep } from "@/components/beanz/shift-dialog";
import { CustomerDisplayControl } from "@/components/beanz/customer-display";
import { DiscountDialog } from "@/components/beanz/discount-dialog";
import { HeldOrdersDialog } from "@/components/beanz/held-orders-dialog";
import { ItemDetailsDialog } from "@/components/beanz/item-details-dialog";
import { VariantDialog } from "@/components/beanz/variant-dialog";
import { OrderPanel } from "@/components/beanz/order-panel";
import { Link } from "@tanstack/react-router";
import { createScrollLink } from "@/pos/order-scroll";
import { dateKey, reportRange } from "@/pos/reports";
import { TouchKeyboard } from "@/components/beanz/touch-keyboard";
import { LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  ApiError,
  errorMessage,
  demoMode,
  isApiError,
  posApi,
  type Branch,
  type Company,
  type HeldOrder,
  type PaymentInput,
  type Product,
  type Sale,
  type Session,
} from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { branchPricing, cleanCustomer, customerLabel, discountPercentOf, emptyCart, hasItems, shouldAskCustomer, type Cart } from "@/pos/cart";
import { buildSale, priceSale, settlePayment } from "@/pos/checkout";
import { canPayOffline, isOfflineInvoice, toOfflineSale } from "@/pos/offline";
import { keepQueuedSale, nextOfflineInvoice } from "@/pos/offline-queue";
import { addProduct, canAddProduct, changeQuantity, orderTotals, stockLeft, type OrderPricing } from "@/pos/order";
import { useOfflineSales } from "@/pos/use-offline-sales";
import { FORCE_REQUEST_DAYS, forceOffered, MANAGER_NO_SHIFT, mayCollect, maySell, type Shift } from "@/pos/shifts";
import { canGiveDiscount, isItemOffer, offerBadgesFor, promotionSummary } from "@/pos/promotions";
import { DEFAULT_SETTINGS, clampCardsPerRow, formatMoney, menuGroups } from "@/pos/settings";
import { fromPrice, hasChoices, menuTiles, type MenuTile } from "@/pos/variants";
import { useCurrentOrder } from "@/session/current-order";
import { useExpireOnSessionError } from "@/session/session-provider";

const ALL = "All";
const CARD_GRID =
  "grid grid-cols-2 gap-3 self-start sm:grid-cols-[repeat(var(--cards-per-row),minmax(0,1fr))]";
/** How many matching items the search dropdown lists. */
const SEARCH_RESULT_LIMIT = 8;
/** Item cards drawn at once; a longer list is narrowed by typing in search. */
const GRID_LIMIT = 120;

/** What the cashier asked for while a cart with items was open. */
type NextStep = { kind: "new" } | { kind: "resume"; order: HeldOrder };

type OpenDialog =
  /** `product` is the item that was tapped on an empty order; it is added once the dialog is answered. */
  | { type: "customer"; mode: "new" | "edit"; product: Product | null; pack?: Pack | null }
  | { type: "held" }
  | { type: "discount" }
  | { type: "checkout" }
  /** The open cart has items: hold it first, or go back to it. */
  | { type: "cart-in-use"; next: NextStep }
  | null;

/**
 * The cashier screen for one company and branch. The route keys it by both, so the cart and
 * everything else here resets when either changes.
 */
export function PosWorkspace({
  session,
  company,
  branch,
}: {
  session: Session;
  company: Company;
  branch: Branch;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(ALL);
  // Kept above the routes: visiting another screen must not empty the order.
  const { cart, setCart, customerAsked, setCustomerAsked } = useCurrentOrder();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The last completed sale, for the customer display's thank-you. In memory only. */
  const [lastSold, setLastSold] = useState<{ id: string; total: number } | undefined>(undefined);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [detailsProduct, setDetailsProduct] = useState<Product | null>(null);
  /** The item whose choices (M, L) are listed; null when none is open. */
  const [choosing, setChoosing] = useState<MenuTile<Product> | null>(null);
  /** The sale just saved, shown with its change and receipt until the cashier presses Done. */
  const [sale, setSale] = useState<Sale | null>(null);
  /** One id per cart being paid, so a repeated Complete sale never saves it twice. */
  const checkoutRequest = useRef<{ cart: Cart; id: string } | null>(null);
  const lines = cart.lines;

  // The open branch's system settings; the defaults apply until they load.
  const settingsQuery = useQuery({
    queryKey: ["settings", session.user.id, company.id, branch.id],
    queryFn: () => posApi.getSettings(session, company, branch),
    retry: false,
    staleTime: 0,
  });
  const settings = settingsQuery.data ?? DEFAULT_SETTINGS;
  const { currency, sellNegativeStock } = settings;
  const groupsFirst = settings.menuView === "groups";
  const touchKeyboard = settings.keyboard === "touch";
  /** Cards in a row from System Settings; phones keep two. */
  const rowStyle = { "--cards-per-row": clampCardsPerRow(settings.cardsPerRow) } as CSSProperties;
  /** Whether the search box's matching-items dropdown is open. */
  const [searchOpen, setSearchOpen] = useState(false);
  const [manualKeyboard, setManualKeyboard] = useState(false);
  const searchKeyboardOpen = searchOpen && (touchKeyboard || manualKeyboard);
  const searchRef = useRef<HTMLInputElement>(null);

  // The branch's tables for Customer Details; the dropdown offers only "No table" until they load.
  const tables = useQuery({
    queryKey: ["tables", session.user.id, company.id, branch.id],
    queryFn: () => posApi.listTables(session, company, branch),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(tables.error);

  // The company's offers; an order is priced without them until they load.
  const promotions = useQuery({
    queryKey: ["promotions", session.user.id, company.id],
    queryFn: () => posApi.listPromotions(session, company),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(promotions.error);

  // The ready-made discounts the cashier may pick; they are the backend's, never typed here.
  const discountOptions = useQuery({
    queryKey: ["discount-options", session.user.id, company.id],
    queryFn: () => posApi.listDiscountOptions(session, company),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(discountOptions.error);

  const heldKey = ["held-orders", session.user.id, company.id, branch.id];
  const heldOrders = useQuery({
    queryKey: heldKey,
    queryFn: () => posApi.listHeldOrders(session, company, branch),
    retry: false,
    staleTime: 0,
  });

  const resume = useMutation({
    mutationFn: (order: HeldOrder) => posApi.resumeHeldOrder(session, company, branch, order.id),
    onSuccess: (order) => {
      // The full cart comes back as it was held, customer details included: no Customer Details step.
      setCart({
        customer: order.customer,
        lines: order.lines,
        ...(order.discount ? { discount: order.discount } : {}),
        ...(order.customerDiscountApplied ? { customerDiscountApplied: true } : {}),
      });
      setCustomerAsked(true);
      setNotice(`Order ${order.reference} resumed.`);
      setDialog(null);
    },
    // Back to the list, which shows what went wrong.
    onError: () => setDialog({ type: "held" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: heldKey }),
  });

  const hold = useMutation({
    mutationFn: ({ draft }: { draft: Cart; next: NextStep | null }) =>
      posApi.holdOrder(session, company, branch, draft),
    // The cart is cleared here and nowhere else: a failed hold leaves it exactly as it was.
    onSuccess: (held, { next }) => {
      setCart(emptyCart());
      setCustomerAsked(false);
      setNotice(`Order ${held.reference} held.`);
      setSheetOpen(false);
      void queryClient.invalidateQueries({ queryKey: heldKey });
      if (next?.kind === "new") setDialog({ type: "customer", mode: "new", product: null });
      else if (next?.kind === "resume") {
        setDialog({ type: "held" });
        resume.mutate(next.order);
      }
      else setDialog(null);
    },
  });

  // The delivery platforms the company has switched on; Checkout offers none until they load.
  const platforms = useQuery({
    queryKey: ["payment-platforms", session.user.id, company.id],
    queryFn: () => posApi.listPaymentPlatforms(session, company),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(platforms.error);

  // The user's own shift in this branch: no sale is completed until it is open.
  const shiftKey = ["shift", session.user.id, company.id, branch.id];
  const shiftQuery = useQuery({
    queryKey: shiftKey,
    queryFn: () => posApi.getShift(session, company, branch),
    staleTime: 0,
  });
  useExpireOnSessionError(shiftQuery.error);
  const shift = shiftQuery.data ?? null;
  const [shiftStep, setShiftStep] = useState<ShiftStep | null>(null);
  const [closedShift, setClosedShift] = useState<Shift | null>(null);
  const openShift = useMutation({
    mutationFn: (openingCash: number) => posApi.openShift(session, company, branch, openingCash),
    onSuccess: (opened) => {
      queryClient.setQueryData(shiftKey, opened);
      setShiftStep(null);
      setNotice("Shift opened.");
    },
  });
  const closeShift = useMutation({
    mutationFn: (input: { countedCash: number; note: string }) => posApi.closeShift(session, company, branch, input),
    onSuccess: (closed) => {
      queryClient.setQueryData(shiftKey, null);
      setClosedShift(closed);
      setShiftStep("closed");
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: shiftKey }),
  });
  useExpireOnSessionError(openShift.error);
  // A shift a cashier left open, which already kept another cashier off its till: only then is force close offered.
  const today = dateKey(new Date());
  const weekAgo = dateKey(addDays(new Date(), -FORCE_REQUEST_DAYS));
  const leftOpenQuery = useQuery({
    queryKey: ["shifts-left-open", session.user.id, company.id, branch.id, weekAgo, today],
    queryFn: () => posApi.listShifts(session, company, branch, reportRange("custom", weekAgo, today)!),
    enabled: mayCollect(company.role ?? ""),
    retry: false,
  });
  const leftOpen = leftOpenQuery.data?.find((item) => forceOffered(company.role ?? "", session.user.id, item)) ?? null;
  useExpireOnSessionError(closeShift.error);
  function showShift(step: "open" | "close") {
    openShift.reset();
    closeShift.reset();
    // The closing figures are read again, so they include the last sale.
    if (step === "close") void queryClient.invalidateQueries({ queryKey: shiftKey });
    setShiftStep(step);
  }

  const checkout = useMutation({
    // Checkout runs without internet too: it then keeps the sale on the device instead of waiting.
    networkMode: "always",
    mutationFn: async ({
      draft,
      payment,
      expectedTotal,
      shown,
    }: {
      draft: Cart;
      payment: PaymentInput;
      expectedTotal: number;
      /** The pricing the cashier's total was worked out with; a sale made without internet is saved at it. */
      shown: OrderPricing;
    }) => {
      if (checkoutRequest.current?.cart !== draft) checkoutRequest.current = { cart: draft, id: crypto.randomUUID() };
      const requestId = checkoutRequest.current.id;
      if (navigator.onLine !== false) {
        try {
          return await posApi.checkout(session, company, branch, { requestId, draft, payment, expectedTotal });
        } catch (error) {
          if (!isApiError(error, "network")) throw error;
        }
      }
      // No internet: the sale is kept on this device under the same request id and sent later, so an
      // attempt that did reach the server is never saved twice.
      // Without internet the till goes by the shift it last saw open.
      if (!shift) throw new ApiError("shift_not_open", "shift_not_open");
      if (!canPayOffline(payment.method)) throw new ApiError("offline_payment", "offline_payment");
      const customer = cleanCustomer(draft.customer);
      const priced = priceSale({ ...draft, customer }, shown);
      try {
        const saved = buildSale(
          {
            id: requestId,
            invoiceNumber: await nextOfflineInvoice(branch.id),
            soldAt: new Date().toISOString(),
            cashierName: session.user.displayName,
          },
          customer,
          priced,
          settlePayment(priced.totals.total, payment),
          settings.currency,
        );
        await keepQueuedSale({
          requestId,
          companyId: company.id,
          branchId: branch.id,
          sale: toOfflineSale(requestId, saved, priced.discounts),
        });
        return saved;
      } catch {
        throw new ApiError("offline_storage", "offline_storage");
      }
    },
    // As with Hold Order, the cart is cleared only once the sale is really saved.
    onSuccess: (saved) => {
      checkoutRequest.current = null;
      setLastSold({ id: saved.id, total: saved.total });
      setCart(emptyCart());
      setCustomerAsked(false);
      if (isOfflineInvoice(saved.invoiceNumber)) {
        setNotice(`Sale ${saved.invoiceNumber} is kept on this device and will be sent when the internet is back.`);
        // The stock on screen follows the sale; the server's count arrives once the sale is sent.
        const sold = new Map(saved.lines.map((line) => [line.id, line.quantity]));
        queryClient.setQueryData<Product[]>(["products", session.user.id, company.id, branch.id], (list) =>
          list?.map((product) =>
            product.stock === undefined ? product : { ...product, stock: product.stock - (sold.get(product.id) ?? 0) },
          ),
        );
      } else setNotice(`Sale ${saved.invoiceNumber} saved.`);
      setSheetOpen(false);
      setDialog(null);
      setSale(saved);
    },
    // Stock and prices may have moved, whether the sale went through or was refused for them.
    onSettled: (saved, error) => {
      // The shift was closed elsewhere since this till last looked.
      if (isApiError(error, "shift_not_open")) void queryClient.invalidateQueries({ queryKey: shiftKey });
      if (saved && isOfflineInvoice(saved.invoiceNumber)) return;
      void queryClient.invalidateQueries({ queryKey: ["products", session.user.id, company.id, branch.id] });
      void queryClient.invalidateQueries({ queryKey: ["promotions", session.user.id, company.id] });
    },
  });
  useExpireOnSessionError(checkout.error);
  const offline = useOfflineSales(session);
  const checkoutFailure = !checkout.isError || isApiError(checkout.error, "session_expired")
    ? null
    : isApiError(checkout.error, "insufficient_stock")
      ? "An item on this order no longer has enough stock. Check the quantities and try again."
      : `The sale was not saved and the order is still open. ${errorMessage(checkout.error)}`;

  useExpireOnSessionError(settingsQuery.error);
  useExpireOnSessionError(heldOrders.error);
  useExpireOnSessionError(hold.error);
  useExpireOnSessionError(resume.error);

  const busy = hold.isPending || resume.isPending || checkout.isPending;
  const holdFailed = hold.isError && !isApiError(hold.error, "session_expired");
  const holdFailure = holdFailed
    ? `This order couldn't be held and is still in your cart. ${errorMessage(hold.error)}`
    : null;

  /** Any change to the cart. Ignored while a hold or resume is in flight so nothing is lost. */
  function updateLines(change: (current: Cart["lines"]) => Cart["lines"]) {
    if (busy) return;
    const lines = change(cart.lines);
    // An order emptied again (Clear, or its last item removed) loses the cashier's discount
    // and asks for customer details afresh.
    setCart((current) => (lines.length === 0 ? { customer: current.customer, lines } : { ...current, lines }));
    if (lines.length === 0) setCustomerAsked(false);
    setNotice(null);
    hold.reset();
  }

  /**
   * An order is taken only inside the cashier's open shift: without one, nothing is added to the
   * order and no customer is added or searched; the cashier is asked to open the shift instead.
   */
  function shiftMissing(): boolean {
    if (shift) return false;
    if (!shiftQuery.isPending || shiftQuery.isError) showShift("open");
    return true;
  }

  function startNewOrder() {
    if (!hasItems(cart) && shiftMissing()) return;
    hold.reset();
    setDialog(
      hasItems(cart)
        ? { type: "cart-in-use", next: { kind: "new" } }
        : { type: "customer", mode: "new", product: null },
    );
  }

  function resumeOrder(order: HeldOrder) {
    resume.reset();
    hold.reset();
    if (hasItems(cart)) setDialog({ type: "cart-in-use", next: { kind: "resume", order } });
    else resume.mutate(order);
  }

  function tapProduct(product: Product, pack: Pack | null = null) {
    if (busy || !canAddProduct(product, quantities.get(product.id) ?? 0, sellNegativeStock)) return;
    if (shiftMissing()) return;
    if (pack && packExpired(pack, new Date().toISOString().slice(0, 10))) setNotice(`This pack expired on ${pack.expiry}.`);
    if (shouldAskCustomer(cart, customerAsked)) setDialog({ type: "customer", mode: "new", product, pack });
    else updateLines((current) => addProduct(current, product, pack));
  }

  /** Enter, or the end of a scan, in a pharmacy: one item found by its code is added with the pack's batch and expiry. */
  function enterCode() {
    const one = found ? oneFound(found) : null;
    if (!one) return;
    tapProduct(one, packDetails(query));
    setQuery("");
  }

  function closeDialog() {
    if (busy) return;
    // A failed hold from the prompt stays visible on the cart, with its retry button.
    setDialog(null);
  }

  const products = useQuery({
    queryKey: ["products", session.user.id, company.id, branch.id],
    queryFn: () => posApi.listProducts(session, company, branch),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(products.error);

  const all = products.data;
  const pricing = useMemo(
    () => branchPricing(cart, promotions.data ?? [], all ?? [], settings),
    [cart, promotions.data, all, settings],
  );
  const totals = orderTotals(lines, pricing);
  const categories = useMemo(() => [ALL, ...new Set((all ?? []).map((p) => p.category))], [all]);
  // A pharmacy sells by code: no item list, only what the typed or scanned code finds.
  const pharmacy = isPharmacy(company.businessType);
  const found = useMemo(() => (pharmacy ? findItems(all ?? [], query) : null), [pharmacy, all, query]);
  const visible = useMemo(() => {
    if (found) return found.items;
    const q = query.trim().toLowerCase();
    return (all ?? []).filter(
      (p) =>
        (category === ALL || p.category === category) &&
        (!q || [p.name, p.category, p.code].some((v) => v?.toLowerCase().includes(q))),
    );
  }, [all, category, query, found]);
  const groups = useMemo(() => menuGroups(all ?? []), [all]);
  // The grid's buttons: the choices of one item share one button. What a code finds is listed item by item.
  const tiles = useMemo(
    (): MenuTile<Product>[] => (found ? visible.map((product) => ({ key: product.id, name: product.name, nameAr: "", choices: [product] })) : menuTiles(visible)),
    [visible, found],
  );
  /** The search dropdown looks through the whole menu, whichever group is open. */
  const searchResults = useMemo(() => {
    if (found) return found.items.slice(0, SEARCH_RESULT_LIMIT);
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return (all ?? [])
      .filter((p) => [p.name, p.category, p.code].some((v) => v?.toLowerCase().includes(q)))
      .slice(0, SEARCH_RESULT_LIMIT);
  }, [all, query, found]);
  /** Groups-first view, before a group is opened or a search is typed: the group cards. */
  const showingGroups = !pharmacy && groupsFirst && category === ALL && query.trim() === "";
  // The customer display follows the cashier's scrolling of the order list.
  const [orderScroll] = useState(createScrollLink);
  const quantities = useMemo(() => new Map(lines.map((line) => [line.id, line.quantity])), [lines]);

  const orderPanel = (
    <OrderPanel
      lines={lines}
      customer={cart.customer}
      discount={cart.discount}
      pricing={pricing}
      onEditDiscount={canGiveDiscount(company.role) ? () => setDialog({ type: "discount" }) : undefined}
      currency={currency}
      onChangeQuantity={(id, delta) => updateLines((current) => changeQuantity(current, id, delta))}
      onClear={() => updateLines(() => [])}
      canIncrease={(id) => {
        const product = all?.find((p) => p.id === id);
        return shift !== null && (!product || canAddProduct(product, quantities.get(id) ?? 0, sellNegativeStock));
      }}
      onEditCustomer={() => {
        if (!shiftMissing()) setDialog({ type: "customer", mode: "edit", product: null });
      }}
      onHold={() => hold.mutate({ draft: cart, next: null })}
      holding={hold.isPending}
      holdError={holdFailure}
      onScrollShare={orderScroll.send}
      notice={notice}
      onCheckout={() => {
        checkout.reset();
        // Selling waits for the shift: an unknown or closed shift asks for the opening cash first.
        if (shift) setDialog({ type: "checkout" });
        else if (!shiftQuery.isPending || shiftQuery.isError) showShift("open");
      }}
    />
  );

  let productArea;
  // A refresh that fails keeps the menu already on screen, so the till can go on selling without internet.
  if (all === undefined && products.isPending) {
    productArea = <LoadingState label="Loading products…" />;
  } else if (all === undefined) {
    productArea = isApiError(products.error, "not_configured") ? (
      <EmptyProducts
        title="No products to show"
        description="Products for this branch will appear here once the product API is connected."
      />
    ) : isApiError(products.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState
        tone="error"
        icon={<CircleAlert />}
        title="Products couldn't be loaded"
        description={errorMessage(products.error)}
      >
        <Button
          className="h-12 px-5"
          onClick={() => void products.refetch()}
          disabled={products.isFetching}
        >
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (all.length === 0) {
    productArea = (
      <EmptyProducts
        title="No products to show"
        description="This branch has no products available to sell."
      />
    );
  } else if (showingGroups) {
    productArea = (
      <ul
        aria-label="Groups"
        style={rowStyle}
        className={CARD_GRID}
      >
        {groups.map((group, index) => (
          <li key={group.name}>
            <button
              type="button"
              onClick={() => setCategory(group.name)}
              className="flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-xl border border-border bg-card text-left transition-colors hover:border-primary hover:bg-accent active:bg-accent"
            >
              {group.imageUrls.length > 0 ? (
                <span
                  data-testid="group-images"
                  className={cn(
                    "grid aspect-4/3 w-full gap-px overflow-hidden bg-border",
                    group.imageUrls.length > 1 && "grid-cols-2",
                    group.imageUrls.length > 2 && "grid-rows-2",
                  )}
                >
                  {group.imageUrls.map((url, position) => (
                    <img
                      key={url}
                      src={url}
                      alt=""
                      width={480}
                      height={360}
                      loading={index < 8 ? "eager" : "lazy"}
                      decoding="async"
                      className={cn(
                        "size-full min-h-0 bg-muted object-cover",
                        // Three pictures: the last one spans the bottom row.
                        group.imageUrls.length === 3 && position === 2 && "col-span-2",
                      )}
                    />
                  ))}
                </span>
              ) : null}
              <span className="flex flex-1 flex-col justify-center p-3">
                <span className="block text-lg leading-snug font-bold text-foreground">
                  {group.name}
                </span>
                <span className="mt-0.5 block text-sm font-medium text-muted-foreground">
                  {group.itemCount} {group.itemCount === 1 ? "item" : "items"}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  } else if (visible.length === 0) {
    productArea = (
      <EmptyProducts
        title={pharmacy && !query.trim() ? "Sell by code" : "No matching products"}
        description={
          pharmacy && !query.trim()
            ? "Scan a pack or type its code, barcode or QR code. One match goes onto the order; several are listed to choose from."
            : query.trim()
            ? `Nothing matches “${query.trim()}”${category === ALL ? "" : ` in ${category}`}.`
            : `There are no products in ${category}.`
        }
      />
    );
  } else {
    productArea = (
      <>
      {tiles.length > GRID_LIMIT ? (
        <p className="mb-3 rounded-lg bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
          Showing the first {GRID_LIMIT} of {tiles.length.toLocaleString()} items. Type a name or code in search to find the others.
        </p>
      ) : null}
      <ul
        aria-label="Products"
        style={rowStyle}
        className={CARD_GRID}
      >
        {tiles.slice(0, GRID_LIMIT).map((tile, index) => {
          const product = tile.choices[0];
          if (!product) return null;
          const choices = hasChoices(tile);
          const inOrder = tile.choices.reduce((sum, choice) => sum + (quantities.get(choice.id) ?? 0), 0);
          const soldOut = !sellNegativeStock && tile.choices.every((choice) => choice.stock === 0);
          const available = tile.choices.some((choice) => canAddProduct(choice, quantities.get(choice.id) ?? 0, sellNegativeStock));
          const badges = [...new Set(tile.choices.flatMap((choice) => offerBadgesFor(choice, promotions.data ?? [])))];
          const picture = tile.choices.find((choice) => choice.imageUrl)?.imageUrl;
          return (
            <li key={tile.key}>
              <div className="relative h-full">
                <button
                type="button"
                aria-label={choices ? `Choose ${tile.name}` : `Add ${product.name} to order`}
                aria-haspopup={choices ? "dialog" : undefined}
                onClick={() => (choices ? setChoosing(tile) : tapProduct(product))}
                disabled={!available}
                className={cn(
                  "relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors",
                  available
                    ? "cursor-pointer hover:border-primary hover:bg-accent active:bg-accent"
                    : "cursor-not-allowed",
                  soldOut && "bg-muted",
                  inOrder > 0 ? "border-primary" : "border-border",
                )}
              >
                {picture ? (
                  <img
                    src={picture}
                    alt=""
                    width={480}
                    height={360}
                    loading={index < 8 ? "eager" : "lazy"}
                    decoding="async"
                    className={cn("aspect-4/3 w-full bg-muted object-cover", soldOut && "opacity-50 grayscale")}
                  />
                ) : null}
                {badges.length > 0 ? (
                  <span className="absolute top-2 left-2 flex max-w-[calc(100%_-_7rem)] flex-col items-start gap-1">
                    {badges.map((badge) => (
                      <span
                        key={badge}
                        data-testid="product-offer"
                        className="rounded-md bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground shadow-sm"
                      >
                        {badge}
                      </span>
                    ))}
                  </span>
                ) : null}
                <span className="flex min-h-24 flex-1 flex-col justify-between p-3">
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-muted-foreground">
                      {product.category}
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 block leading-snug font-semibold",
                        soldOut ? "text-muted-foreground" : "text-foreground",
                      )}
                    >
                      {tile.name}
                    </span>
                  </span>
                  <span className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
                    <span
                      className={cn(
                        "text-lg font-bold tabular-nums",
                        soldOut ? "text-muted-foreground" : "text-primary",
                      )}
                    >
                      {choices ? `From ${formatMoney(fromPrice(tile), currency)}` : formatMoney(product.price, currency)}
                    </span>
                    {choices ? (
                      <span data-testid="product-choices" className="text-xs font-semibold whitespace-nowrap text-foreground/70 tabular-nums">
                        {tile.choices.length} choices
                      </span>
                    ) : product.stock === undefined ? null : (
                      <span
                        data-testid="product-stock"
                        className={cn(
                          "text-xs font-semibold whitespace-nowrap tabular-nums",
                          soldOut || !available ? "text-muted-foreground" : "text-foreground/70",
                        )}
                      >
                        {soldOut ? "Out of stock" : available ? `Stock: ${stockLeft(product, inOrder, sellNegativeStock)}` : `All ${product.stock} in order`}
                      </span>
                    )}
                  </span>
                </span>
                {inOrder > 0 ? (
                  <span
                    aria-label={`${inOrder} in order`}
                    className="absolute top-2.5 right-15 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-sm font-bold text-primary-foreground shadow-brand tabular-nums"
                  >
                    {inOrder}
                  </span>
                ) : null}
              </button>
              {/* Each choice has its own details, so a button with choices carries no details button. */}
              {choices ? null : (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={`View ${product.name} details`}
                title={`View ${product.name} details`}
                aria-haspopup="dialog"
                onClick={() => setDetailsProduct(product)}
                className="absolute top-2.5 right-2.5 size-11 rounded-full border border-border bg-background/95 text-foreground shadow-sm hover:bg-background [&_svg]:size-5"
              >
                <Eye aria-hidden="true" />
                </Button>
              )}
              </div>
            </li>
          );
        })}
      </ul>
      </>
    );
  }

  const centered = all === undefined || (!showingGroups && visible.length === 0);

  return (
    <>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_27rem]">
        <section aria-label="Products" className="flex min-h-0 min-w-0 flex-col">
          {!offline.online || offline.waiting > 0 ? (
            <div
              role="status"
              data-testid="offline-status"
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-muted px-4 py-2.5 text-sm font-medium text-foreground"
            >
              <WifiOff aria-hidden="true" className="size-5 shrink-0 text-primary" />
              <p className="min-w-0 flex-1">
                {!offline.online
                  ? "No internet. You can keep selling with Cash, a card or Mada."
                  : offline.sending
                    ? "Sending sales made without internet…"
                    : offline.refused > 0
                      ? "Some sales made without internet could not be saved yet."
                      : "Sales made without internet are waiting to be sent."}{" "}
                {offline.waiting > 0
                  ? `${offline.waiting} ${offline.waiting === 1 ? "sale is" : "sales are"} kept on this device.`
                  : null}
              </p>
              {offline.online && offline.waiting > 0 ? (
                <Button variant="outline" className="h-11 px-4" onClick={() => void offline.send()} disabled={offline.sending}>
                  <RefreshCw /> Send now
                </Button>
              ) : null}
            </div>
          ) : null}
          {shiftQuery.isPending ? null : (
            <div
              role="status"
              data-testid="shift-status"
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2 text-sm font-medium text-foreground"
            >
              <Clock aria-hidden="true" className="size-5 shrink-0 text-primary" />
              <p className="min-w-0 flex-1">
                {shiftQuery.isError && !shift
                  ? "Your shift couldn't be checked. Check the connection and try again."
                  : shift
                    ? `Shift open since ${format(parseISO(shift.openedAt), "dd MMM HH:mm")} · Opening cash ${formatMoney(shift.openingCash, currency)}`
                    : maySell(company.role ?? "")
                      ? "Your shift is not open. Open it to complete sales."
                      : MANAGER_NO_SHIFT}
              </p>
              {/* A shift a cashier left open is force closed from the Shifts list in Reports. */}
              {leftOpen ? (
                <Button asChild variant="outline" className="h-11 px-4">
                  <Link to="/force-close">
                    Force close {leftOpen.cashierName || "a cashier"}&apos;s shift
                  </Link>
                </Button>
              ) : null}
              {shiftQuery.isError && !shift ? (
                <Button variant="outline" className="h-11 px-4" onClick={() => void shiftQuery.refetch()}>
                  <RefreshCw /> Try again
                </Button>
              ) : shift ? (
                <Button variant="outline" className="h-11 px-4" onClick={() => showShift("close")}>
                  Close shift
                </Button>
              ) : maySell(company.role ?? "") ? (
                <Button className="h-11 px-4" onClick={() => showShift("open")}>
                  Open shift
                </Button>
              ) : null}
            </div>
          )}
          <div className="border-b border-border bg-background p-3 sm:p-4">
            <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_auto]">
              <div
                role="group"
                aria-label="Orders"
                className="grid grid-cols-2 gap-3 xl:order-last xl:grid-cols-3"
              >
                <Button
                  className="h-14 px-5 text-base font-semibold"
                  onClick={startNewOrder}
                  disabled={busy}
                >
                  <Plus /> New Order
                </Button>
                <Button
                  variant="outline"
                  className="h-14 px-5 text-base font-semibold"
                  onClick={() => {
                    resume.reset();
                    setDialog({ type: "held" });
                  }}
                >
                  <PauseCircle /> Held Orders
                  {heldOrders.data && heldOrders.data.length > 0 ? (
                    <span
                      data-testid="held-count"
                      aria-label={`${heldOrders.data.length} on hold`}
                      className="flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground tabular-nums"
                    >
                      {heldOrders.data.length}
                    </span>
                  ) : null}
                </Button>
                <CustomerDisplayControl cart={cart} company={company} branch={branch} currency={currency} pricing={pricing} layout={settings.displayLayout} adsUrl={settings.adsOff ? undefined : settings.adsUrl} ads={settings} sale={lastSold} scroll={orderScroll} />
              </div>
              <div
                className="relative"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) {
                    setSearchOpen(false);
                    setManualKeyboard(false);
                  }
                }}
              >
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-7 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  ref={searchRef}
                  type="text"
                  role="searchbox"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoFocus
                  value={query}
                  // With the on-screen keyboard on, the device's own keyboard stays hidden.
                  inputMode={touchKeyboard || manualKeyboard ? "none" : undefined}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  onClick={() => setSearchOpen(true)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && pharmacy) {
                      // A scanner's Enter ends here; it must not also press a button in the box that opens next.
                      event.preventDefault();
                      enterCode();
                    }
                    if (event.key === "Escape") {
                      setSearchOpen(false);
                      setManualKeyboard(false);
                    }
                  }}
                  placeholder={pharmacy ? "Code, barcode or QR code" : "Search products by name, code or barcode"}
                  aria-label={pharmacy ? "Code, barcode or QR code" : "Search products"}
                  aria-expanded={searchOpen && query.trim() !== ""}
                  aria-controls="product-search-panel"
                  className={cn("h-14 bg-card pl-12 text-base md:text-base", touchKeyboard ? "pr-14" : "pr-24")}
                />
                {!touchKeyboard ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Show search keyboard"
                    title="Show search keyboard"
                    aria-expanded={searchKeyboardOpen}
                    aria-controls="search-touch-keyboard"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setManualKeyboard(true);
                      setSearchOpen(true);
                      searchRef.current?.focus();
                    }}
                    className="absolute top-1.5 right-1.5 size-11 text-muted-foreground"
                  >
                    <Keyboard aria-hidden="true" className="size-5" />
                  </Button>
                ) : null}
                {query === "" ? null : (
                  <button
                    type="button"
                    aria-label="Clear search"
                    title="Clear search"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                    className={cn("absolute top-1.5 flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", touchKeyboard ? "right-1.5" : "right-12")}
                  >
                    <X aria-hidden="true" className="size-5" />
                  </button>
                )}
                {searchOpen && query.trim() !== "" ? (
                  <div
                    id="product-search-panel"
                    className="absolute top-full left-0 z-30 mt-2 w-[max(100%,min(36rem,calc(100vw_-_1.5rem)))] space-y-3 rounded-xl border border-border bg-card p-3 shadow-lg"
                  >
                    {searchResults.length === 0 ? (
                      <p className="px-1 py-2 text-sm text-muted-foreground">Nothing matches “{query.trim()}”.</p>
                    ) : (
                      <ul aria-label="Search results" className="max-h-72 divide-y divide-border overflow-y-auto">
                        {searchResults.map((product) => {
                          const inOrder = quantities.get(product.id) ?? 0;
                          const available = canAddProduct(product, inOrder, sellNegativeStock);
                          return (
                            <li key={product.id}>
                              <button
                                type="button"
                                disabled={!available}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => {
                                  // The typed text stays, so more matching items can be added; the X clears it.
                                  // In a pharmacy the pick is one of several the scan found: it takes the pack along.
                                  if (pharmacy) {
                                    tapProduct(product, packDetails(query));
                                    setQuery("");
                                  } else tapProduct(product);
                                }}
                                className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {product.imageUrl ? (
                                  <img
                                    data-testid="search-result-image"
                                    src={product.imageUrl}
                                    alt=""
                                    width={64}
                                    height={48}
                                    decoding="async"
                                    className={cn("h-12 w-16 shrink-0 rounded-md bg-muted object-cover", !available && "grayscale")}
                                  />
                                ) : (
                                  <span aria-hidden="true" className="h-12 w-16 shrink-0 rounded-md bg-muted" />
                                )}
                                <span className="min-w-0">
                                  <span className="block truncate font-semibold text-foreground">{product.name}</span>
                                  <span className="block truncate text-xs text-muted-foreground">
                                    {product.category}
                                    {available ? "" : " · Out of stock"}
                                  </span>
                                </span>
                                <span className="font-bold text-primary tabular-nums">{formatMoney(product.price, currency)}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ) : null}
                {/* The on-screen keyboard sits along the bottom of the screen, apart from the dropdown. */}
                {searchKeyboardOpen ? (
                  <div
                    id="search-touch-keyboard"
                    data-testid="search-keyboard"
                    className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card p-3 shadow-lg"
                  >
                    <div className="mx-auto mb-1.5 flex max-w-3xl justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Close search keyboard"
                        title="Close keyboard"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setSearchOpen(false);
                          setManualKeyboard(false);
                        }}
                        className="size-13 text-foreground [&_svg]:size-7"
                      >
                        <X aria-hidden="true" className="size-5" />
                      </Button>
                    </div>
                    <TouchKeyboard
                      layout="text"
                      className="mx-auto max-w-3xl"
                      onKey={(c) => setQuery((current) => current + c)}
                      onBackspace={() => setQuery((current) => current.slice(0, -1))}
                      onDone={() => {
                        setSearchOpen(false);
                        setManualKeyboard(false);
                      }}
                    />
                  </div>
                ) : null}
              </div>
            </div>
            {groupsFirst ? (
              category === ALL ? null : (
                <div className="mt-3 flex items-center gap-3">
                  <Button
                    variant="outline"
                    className="h-11 px-4 font-semibold"
                    onClick={() => {
                      setCategory(ALL);
                      setQuery("");
                    }}
                  >
                    <ArrowLeft /> Back
                  </Button>
                  <h2 data-testid="open-group" className="min-w-0 truncate text-lg font-bold text-foreground">
                    {category}
                  </h2>
                </div>
              )
            ) : !pharmacy && categories.length > 2 ? (
              <div
                role="group"
                aria-label="Categories"
                className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 py-1"
              >
                {categories.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={category === name}
                    onClick={() => setCategory(name)}
                    className={cn(
                      "h-11 shrink-0 cursor-pointer rounded-full border px-4 text-sm font-semibold whitespace-nowrap transition-colors",
                      category === name
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-accent hover:text-accent-foreground",
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div
            className={cn(
              "flex min-h-0 flex-1 overflow-y-auto p-3 sm:p-4",
              centered && "items-center justify-center",
            )}
          >
            {centered ? productArea : <div className="w-full">{productArea}</div>}
          </div>
        </section>

        <aside
          aria-label="Order"
          className="hidden min-h-0 border-l border-border bg-card lg:block"
        >
          {orderPanel}
        </aside>
      </div>

      {/* Tablets and phones: the order stays one tap away at the bottom of the screen. */}
      <div className="border-t border-border bg-card p-3 lg:hidden">
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" className="h-14 w-full justify-between px-4 text-base">
              <span className="flex items-center gap-2 font-semibold">
                <ReceiptText /> View order · {totals.itemCount}{" "}
                {totals.itemCount === 1 ? "item" : "items"}
              </span>
              <span className="font-bold tabular-nums">{formatMoney(totals.total, currency)}</span>
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
            <SheetTitle className="sr-only">Current order</SheetTitle>
            <SheetDescription className="sr-only">
              Items, quantities and totals for this order.
            </SheetDescription>
            {orderPanel}
          </SheetContent>
        </Sheet>
      </div>

      <CustomerDialog
        open={dialog?.type === "customer"}
        mode={dialog?.type === "customer" ? dialog.mode : "new"}
        initial={
          dialog?.type === "customer" && (dialog.mode === "edit" || dialog.product)
            ? cart.customer
            : emptyCart().customer
        }
        currency={currency}
        findByCard={(cardNumber) => posApi.findCustomerByCard(session, company, cardNumber)}
        tables={tables.data ?? []}
        touchKeyboard={touchKeyboard}
        onCancel={closeDialog}
        onSubmit={(customer) => {
          // New Order opens a fresh cart; editing keeps the items already on it.
          const isNew = dialog?.type === "customer" && dialog.mode === "new";
          const product = dialog?.type === "customer" ? dialog.product : null;
          setCart((current) =>
            product
              ? { customer, lines: addProduct(current.lines, product, dialog?.type === "customer" ? dialog.pack : null) }
              : isNew
                ? emptyCart(customer)
                : withCustomer(current, customer),
          );
          if (isNew) {
            setCustomerAsked(true);
            setNotice(null);
            hold.reset();
          }
          setDialog(null);
        }}
      />

      <CheckoutDialog
        key={dialog?.type === "checkout" ? "open" : "closed"}
        open={dialog?.type === "checkout"}
        total={totals.total}
        tax={totals.tax}
        taxPercent={totals.taxPercent}
        itemCount={totals.itemCount}
        currency={currency}
        enabledPaymentMethods={settings.enabledPaymentMethods}
        cashNoteButtons={settings.cashNoteButtons === true}
        prepaidBalance={cart.customer.card?.prepaidBalance}
        platforms={platforms.data ?? []}
        touchKeyboard={touchKeyboard}
        pending={checkout.isPending}
        error={checkoutFailure}
        onCancel={closeDialog}
        onPay={(payment) => checkout.mutate({ draft: cart, payment, expectedTotal: totals.total, shown: pricing })}
      />

      <ShiftDialog
        key={shiftStep ?? "shut"}
        step={shiftStep}
        shift={shiftStep === "closed" ? closedShift : shift}
        currency={currency}
        touchKeyboard={touchKeyboard}
        pending={openShift.isPending || closeShift.isPending}
        error={
          openShift.isError && !isApiError(openShift.error, "session_expired")
            ? `The shift was not opened. ${errorMessage(openShift.error)}`
            : closeShift.isError && !isApiError(closeShift.error, "session_expired")
              ? `The shift was not closed. ${errorMessage(closeShift.error)}`
              : null
        }
        blocked={
          offline.waiting > 0
            ? "Sales made without internet are still on this device. Send them before closing the shift."
            : hasItems(cart)
              ? "The current order still has items. Complete or hold it before closing the shift."
              : null
        }
        refused={maySell(company.role ?? "") ? null : MANAGER_NO_SHIFT}
        onOpen={(openingCash) => openShift.mutate(openingCash)}
        onClose={(input) => closeShift.mutate(input)}
        onDismiss={() => setShiftStep(null)}
      />

      <SaleReceiptDialog sale={sale} company={company} branch={branch} settings={settings} onClose={() => setSale(null)} />

      <ItemDetailsDialog product={detailsProduct} currency={currency} onClose={() => setDetailsProduct(null)} />

      <VariantDialog
        tile={choosing}
        currency={currency}
        sellNegativeStock={sellNegativeStock}
        inOrder={(id) => quantities.get(id) ?? 0}
        onPick={(product) => {
          setChoosing(null);
          tapProduct(product);
        }}
        onClose={() => setChoosing(null)}
      />

      <DiscountDialog
        open={dialog?.type === "discount"}
        selected={cart.discount}
        options={discountOptions.data}
        optionsError={discountOptions.isError ? errorMessage(discountOptions.error) : null}
        onRetryOptions={() => void discountOptions.refetch()}
        itemOffers={(promotions.data ?? [])
          .filter((promotion) => promotion.active && isItemOffer(promotion.rule))
          .map((promotion) => ({
            id: promotion.id,
            name: promotion.name,
            summary: promotionSummary(promotion.rule, currency, (id) => all?.find((p) => p.id === id)?.name),
          }))}
        customerPercent={discountPercentOf(cart.customer)}
        customerApplied={cart.customerDiscountApplied === true}
        currency={currency}
        onClose={closeDialog}
        onPick={(discount) =>
          setCart((current) => {
            const { discount: _previous, ...rest } = current;
            return discount ? { ...rest, discount } : rest;
          })
        }
        onToggleCustomer={() =>
          setCart((current) => {
            const { customerDiscountApplied: applied, ...rest } = current;
            return applied ? rest : { ...rest, customerDiscountApplied: true };
          })
        }
      />

      <HeldOrdersDialog
        open={dialog?.type === "held"}
        onClose={closeDialog}
        orders={heldOrders}
        place={`${company.name} · ${branch.name}`}
        onResume={resumeOrder}
        resumingId={resume.isPending ? resume.variables.id : null}
        resumeError={resume.error}
        currency={currency}
      />

      <Dialog
        open={dialog?.type === "cart-in-use"}
        onOpenChange={(next) => (next ? undefined : closeDialog())}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Current order has items</DialogTitle>
            <DialogDescription>
              {customerLabel(cart.customer)} · {totals.itemCount}{" "}
              {totals.itemCount === 1 ? "item" : "items"} · {formatMoney(totals.total, currency)}. Hold it to{" "}
              {dialog?.type === "cart-in-use" && dialog.next.kind === "resume"
                ? `resume ${dialog.next.order.reference}`
                : "start a new order"}
              , or return to it. Nothing on it is lost either way.
            </DialogDescription>
          </DialogHeader>
          {holdFailure ? (
            <p
              role="alert"
              className="flex gap-2 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive"
            >
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{holdFailure}</span>
            </p>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" className="h-12 px-5" onClick={closeDialog} disabled={busy}>
              Return to Order
            </Button>
            <Button
              className="h-12 px-5"
              disabled={busy}
              onClick={() => {
                if (dialog?.type === "cart-in-use") hold.mutate({ draft: cart, next: dialog.next });
              }}
            >
              {busy ? <Spinner className="size-4" /> : null}
              {holdFailure
                ? "Try Again"
                : dialog?.type === "cart-in-use" && dialog.next.kind === "resume"
                  ? "Hold & Resume"
                  : "Hold & Start New"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A changed customer on the open order; a different customer discount must be pressed again. */
function withCustomer(cart: Cart, customer: Cart["customer"]): Cart {
  if (discountPercentOf(customer) === discountPercentOf(cart.customer)) return { ...cart, customer };
  const { customerDiscountApplied: _applied, ...rest } = cart;
  return { ...rest, customer };
}

function EmptyProducts({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex max-w-sm flex-col items-center rounded-2xl border border-dashed border-border px-6 py-12 text-center">
      <PackageSearch aria-hidden="true" className="size-12 text-muted-foreground/60" />
      <h2 className="mt-4 text-lg font-semibold text-foreground">{title}</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
