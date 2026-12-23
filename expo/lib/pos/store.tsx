import { type Pack, withQuantity } from "./lookup";
import * as Crypto from "expo-crypto";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";

import {
  correctPosHandover,
  takeBackPosHandover,
  listPosHandovers,
  changePosStock,
  checkoutPosOrder,
  closePosShift,
  forceClosePosShift,
  getPosForceShift,
  getPosShiftPeople,
  type GetPosShiftPeopleOutput,
  getPosDevice,
  getPosReport,
  getPosSession,
  getPosShift,
  getPosTill,
  holdPosOrder,
  listPosBranches,
  listPosShifts,
  listPosOpenShifts,
  openPosShift,
  registerPosDevice,
  resumePosHeldOrder,
  savePosSettings,
  findPosReturnSale,
  returnPosSale,
  syncPosOfflineSale,
} from "@/lib/api.gen";
import { ApiError } from "@/lib/lovable-api";
import { supabase } from "@/integrations/supabase/client";

import { DEVICE_NOT_VERIFIED, DEVICE_PLATFORM, deviceId, deviceMaySell, type DeviceState, toDeviceState } from "./device";
import { reportDays } from "./report";
import { freeUnitsDue, orderTotals, type OrderPricing, settlePayment, stockLeft, stockProblem } from "./money";
import { offlineSale } from "./offline";
import { type CloseHandover, type DeviceShift, type IncomingCash, type OpenShiftBranch, type OutgoingCash, SHIFT_NOT_OPEN, type Shift, type WaitingHandover } from "./shift";
import type { ReturnLineInput, ReturnableSale, SaleReturn } from "./returns";
import { keepQueuedSale, listQueuedSales, nextOfflineInvoice, removeQueuedSale } from "./offline-queue";
import { setMenuNames } from "../i18n";
import { DEFAULT_SETTINGS, isNoConnection, problemCode, problemText, signInEmail, toHeldOrder, toReport, toSale, toSettings, toTill } from "./till";
import type {
  Branch,
  Company,
  DiscountOption,
  HeldOrder,
  OrderCustomer,
  OrderDraft,
  OrderLine,
  PaymentMethod,
  Product,
  Promotion,
  Report,
  Sale,
  Settings,
  Till,
  User,
} from "./types";

type Result = { ok: true } | { ok: false; problem: string };
/** What a screen is waiting on: nothing yet, the answer, or a failure it can retry. */
type Loaded = "loading" | "ready" | "failed";
const NO_CUSTOMER: OrderCustomer = { mobile: "", name: "" };
const EMPTY: OrderDraft = { customer: NO_CUSTOMER, lines: [] };
const DEVICE_UNKNOWN: DeviceState = { status: "unknown", name: "" };

export const WALK_IN = "Walk-in Customer";
export const customerLabel = (customer: { name: string }) => customer.name.trim() || WALK_IN;

/** Takeaway orders have no table; blanks are trimmed away. A customer changed by hand loses the card's discount. */
export function cleanCustomer(customer: OrderCustomer): OrderCustomer {
  return {
    mobile: customer.mobile.trim(),
    name: customer.name.trim(),
    ...(customer.takeaway ? { takeaway: true } : customer.table?.trim() ? { table: customer.table.trim() } : {}),
  };
}

interface PosState {
  user: User | null;
  company: Company | null;
  branch: Branch | null;
  isAdmin: boolean;
  companies: Company[];
  branches: Branch[];
  /** Whether the open company's branch list has arrived. */
  branchesLoaded: Loaded;
  /** Whether the open branch's menu, settings and held orders have arrived. */
  tillLoaded: Loaded;
  /** The open branch's menu with its stock as the server last reported it. */
  products: Product[];
  promotions: Promotion[];
  discountOptions: DiscountOption[];
  tables: string[];
  settings: Settings;
  order: OrderDraft;
  totals: ReturnType<typeof orderTotals>;
  /** True once Customer Details was answered for the open order. */
  customerAsked: boolean;
  heldOrders: HeldOrder[];
  /** The report last loaded, so an invoice can be opened from it. */
  report: Report | null;
  lastSale: Sale | null;
  /** Whether this device may sell in the open branch: it registers with the branch's licence key, then the admin approves it. */
  device: DeviceState;
  /** Asks the server again where this device stands. */
  checkDevice(): Promise<Result>;
  registerDevice(licenseKey: string, name: string): Promise<Result>;
  /** The signed-in user's own open shift in the branch; null when none is open. No sale is completed without one. */
  shift: Shift | null;
  /** Whether the server has said where the shift stands. */
  shiftLoaded: Loaded;
  /** Asks the server again for the shift and its sales so far. */
  checkShift(): Promise<Result>;
  /** Cash the previous cashier handed to this user, waiting to be confirmed when they open their shift; null when none. */
  incoming: IncomingCash | null;
  /** Cash this user handed to the next cashier that is not confirmed yet; null when none. */
  outgoing: OutgoingCash | null;
  /** Takes that cash back: the shift close is undone and the same shift carries on. */
  takeBackHandover(shiftId: string): Promise<Result>;
  /** Another cashier's shift still open on this device; while it is, only an admin or manager gets in, to force close it. */
  deviceShift: DeviceShift | null;
  /** For an admin or manager: the figures of another cashier's open shift, before force closing it. */
  forceShift(shiftId: string, inBranchId?: string): Promise<{ ok: true; shift: Shift } | { ok: false; problem: string }>;
  /** Closes a shift its cashier left open, with the cash counted in the drawer and who takes it. `inBranchId` is the shift's branch when it is not the open one. */
  forceCloseShift(shiftId: string, countedCash: number, note: string, handover: CloseHandover, inBranchId?: string): Promise<{ ok: true; shift: Shift } | { ok: false; problem: string }>;
  /** For an admin or manager: the company's branches they may see that have a shift open right now. */
  openShifts(): Promise<{ ok: true; branches: OpenShiftBranch[] } | { ok: false; problem: string }>;
  /** Sales Return: the invoice of this branch with that number and what is left to return on it; null when there is none. */
  findReturnSale(invoiceNumber: string): Promise<{ ok: true; sale: ReturnableSale | null } | { ok: false; problem: string }>;
  /** Saves a return in the cashier's open shift. `requestId` stays the same for a retry of the same return. */
  returnSale(input: { saleId: string; lines: ReturnLineInput[]; reason: string; note: string; expectedTotal: number; requestId: string }): Promise<{ ok: true; saved: SaleReturn } | { ok: false; problem: string }>;
  /** For an admin or manager: cash handed to a next cashier in the branch that still waits for them. */
  waitingHandovers(): Promise<{ ok: true; handovers: WaitingHandover[] } | { ok: false; problem: string }>;
  /** Sets the cash found in the cash box for a waiting handover, with the reason it differs. */
  correctHandover(shiftId: string, amount: number, reason: string): Promise<{ ok: true; handover: WaitingHandover } | { ok: false; problem: string }>;
  /** Opens the shift with the cash typed; with `fromShiftId` it confirms the cash handed over, which must be that exact amount. */
  openShift(openingCash: number, fromShiftId?: string): Promise<Result>;
  /** Closes the shift with the cash counted and who takes it; the answer is the closed shift with its difference. */
  closeShift(countedCash: number, note: string, handover: CloseHandover): Promise<{ ok: true; shift: Shift } | { ok: false; problem: string }>;
  /** Who the cash can go to at closing: authorized persons and the branch's other users. */
  shiftPeople(forShiftId?: string, inBranchId?: string): Promise<{ ok: true; people: GetPosShiftPeopleOutput } | { ok: false; problem: string }>;
  /** Shifts opened in a period in the open branch: every cashier's for the admin, the user's own otherwise. */
  listShifts(range: { from: Date; to: Date }, own?: boolean): Promise<{ ok: true; shifts: Shift[] } | { ok: false; problem: string }>;
  /** True while the server can't be reached; the till keeps selling and keeps the sales on the phone. */
  offline: boolean;
  /** Sales made without internet that the server does not have yet, and how many of them it refused. */
  waitingSales: number;
  refusedSales: number;
  sendingSales: boolean;
  /** Sends the waiting sales now. */
  sendWaitingSales(): void;
  signIn(username: string, password: string): Promise<Result>;
  /** Changes the signed-in user's own password, after checking the current one. */
  changePassword(current: string, next: string): Promise<Result>;
  /** Signs out; an order with items is put on hold first, and the user stays signed in when that fails. */
  signOut(): Promise<{ ok: true; held: boolean } | { ok: false; problem: string }>;
  chooseCompany(company: Company): void;
  chooseBranch(branch: Branch): void;
  /** Leaves the branch to pick another company or branch; an order with items is put on hold first. */
  leaveBranch(): Promise<{ ok: true; held: boolean } | { ok: false; problem: string }>;
  /** Loads the branch list or the till again, after a failure or to see other tills' changes. */
  reload(): void;
  /** Loads the open branch's menu again and gives its items, or null when it could not be loaded. */
  refreshMenu(): Promise<Product[] | null>;
  stockLeft(product: Product): number | null;
  canAdd(product: Product): boolean;
  /** Adds one of the item; a scanned pack's batch and expiry stay on its line. */
  add(product: Product, pack?: Pack | null): void;
  /** Empties the current order for the next customer; the answer puts the emptied order back. */
  newOrder(): () => void;
  setQuantity(id: string, quantity: number): void;
  restore(line: OrderLine, index: number): void;
  setCustomer(customer: OrderCustomer): void;
  setDiscount(discount: DiscountOption | null): void;
  hold(): Promise<Result>;
  resume(id: string): Promise<Result>;
  completeSale(input: { method: PaymentMethod; given: number | null; reference: string }): Promise<Result>;
  saveSettings(settings: Settings): Promise<Result>;
  changeStock(input: { productId: string; type: "stock_in" | "stock_out"; quantity: number | null; reason: string; note: string }): Promise<Result>;
  loadReport(range: { from: Date; to: Date }, onlyBranchId: string | null): Promise<Result>;
}

const PosContext = createContext<PosState | null>(null);

// The order, the signed-in user and what the server sent live in memory only: closing the app signs out and
// clears the order, as on the website. Every record is read from and saved to the BeanzPOS server.
export function PosProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [company, setCompany] = useState<Company | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState<Loaded>("loading");
  const [branch, setBranch] = useState<Branch | null>(null);
  const [till, setTill] = useState<Till | null>(null);
  const [tillLoaded, setTillLoaded] = useState<Loaded>("loading");
  const [order, setOrder] = useState<OrderDraft>(EMPTY);
  const [customerAsked, setCustomerAsked] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [lastSale, setLastSale] = useState<Sale | null>(null);
  /** Goes up whenever the user, company or branch changes, so a late answer for the old one is dropped. */
  const scope = useRef(0);
  /** One request id per order as it stands: a repeated Complete sale of the same order never saves twice. */
  const attempt = useRef<{ order: OrderDraft; id: string } | null>(null);
  const settingsSave = useRef(0);
  const [offline, setOffline] = useState(false);
  const [waiting, setWaiting] = useState({ total: 0, refused: 0 });
  const [sendingSales, setSendingSales] = useState(false);
  const sendingNow = useRef(false);
  const [device, setDevice] = useState<DeviceState>(DEVICE_UNKNOWN);
  const [shift, setShift] = useState<Shift | null>(null);
  const [shiftLoaded, setShiftLoaded] = useState<Loaded>("loading");
  const [incoming, setIncoming] = useState<IncomingCash | null>(null);
  const [outgoing, setOutgoing] = useState<OutgoingCash | null>(null);
  const [deviceShift, setDeviceShift] = useState<DeviceShift | null>(null);

  const countWaiting = useCallback(async () => {
    try {
      const list = await listQueuedSales();
      setWaiting({ total: list.length, refused: list.filter((entry) => entry.problem !== undefined).length });
    } catch {
      // A phone whose storage can't be read has nothing to show as waiting.
    }
  }, []);

  /** Sends the sales made without internet, oldest first; one the server has is removed from the phone. */
  const sendWaiting = useCallback(async () => {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSendingSales(true);
    try {
      for (const entry of await listQueuedSales()) {
        try {
          await syncPosOfflineSale({ companyId: entry.companyId, branchId: entry.branchId, sale: entry.sale, deviceId: await deviceId() });
          await removeQueuedSale(entry.requestId);
          setOffline(false);
        } catch (problem) {
          if (isNoConnection(problem)) {
            setOffline(true);
            break;
          }
          // The sign-in has ended, or the app must update first: everything keeps waiting.
          if (!(problem instanceof ApiError) || problem.status === 401) break;
          const reason = problemCode(problem) || "server";
          if (entry.problem !== reason) await keepQueuedSale({ ...entry, problem: reason });
        }
      }
    } catch {
      // The phone's storage could not be read; the next round tries again.
    } finally {
      sendingNow.current = false;
      setSendingSales(false);
      await countWaiting();
    }
  }, [countWaiting]);

  // Waiting sales go out when someone signs in, when the app comes back to the front, and every half
  // minute while any wait.
  const signedIn = user !== null;
  useEffect(() => {
    void countWaiting();
    if (!signedIn) return;
    void sendWaiting();
    const front = AppState.addEventListener("change", (state) => {
      if (state === "active") void sendWaiting();
    });
    return () => front.remove();
  }, [signedIn, countWaiting, sendWaiting]);
  useEffect(() => {
    if (!signedIn || waiting.total === 0) return;
    const timer = setInterval(() => void sendWaiting(), 30_000);
    return () => clearInterval(timer);
  }, [signedIn, waiting.total, sendWaiting]);

  // Reopening the app always asks for sign-in again; nothing of an earlier session is used.
  useEffect(() => {
    void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }, []);

  const settings = till?.settings ?? DEFAULT_SETTINGS;
  const products = till?.products ?? [];
  const promotions = till?.promotions ?? [];
  const pricing = useMemo<OrderPricing>(() => {
    const categories = new Map((till?.products ?? []).map((product) => [product.id, product.category]));
    return {
      cardPercent: order.customerDiscountApplied ? (order.customer.discountPercent ?? 0) : 0,
      discount: order.discount,
      promotions: till?.promotions ?? [],
      categoryOf: (id) => categories.get(id),
      taxPercent: settings.taxPercent,
      taxIncluded: settings.taxIncludedInPrices,
    };
  }, [till, order.discount, order.customer.discountPercent, order.customerDiscountApplied, settings.taxPercent, settings.taxIncludedInPrices]);
  // The item's own Include VAT choice wins over what a held order remembered, as on the website.
  const pricedLines = useMemo(() => {
    const included = new Map((till?.products ?? []).map((product) => [product.id, product.isIncludeVat]));
    return order.lines.map((line) => (included.has(line.id) ? { ...line, taxIncluded: included.get(line.id) === true } : line));
  }, [till, order.lines]);
  const totals = useMemo(() => orderTotals(pricedLines, pricing), [pricedLines, pricing]);

  const isAdmin = company?.role === "admin";

  const clearOrder = () => {
    setOrder(EMPTY);
    setCustomerAsked(false);
  };

  const loadTill = useCallback(async (inCompany: Company, inBranch: Branch, quiet = false) => {
    const mine = scope.current;
    if (!quiet) setTillLoaded("loading");
    try {
      const next = toTill(await getPosTill({ companyId: inCompany.id, branchId: inBranch.id }));
      if (scope.current !== mine) return null;
      setTill(next);
      // Items and groups show under their Arabic names when the app is in Arabic.
      setMenuNames([...next.products.map((product) => ({ name: product.name, nameAr: product.nameAr })), ...next.products.map((product) => ({ name: product.category, nameAr: product.categoryAr })), ...next.products.filter((product) => product.variantItem).map((product) => ({ name: product.variantItem, nameAr: product.variantItemAr }))]);
      setTillLoaded("ready");
      setOffline(false);
      return next;
    } catch (problem) {
      if (isNoConnection(problem)) setOffline(true);
      // A quiet refresh that fails keeps what is on screen; the next action reports the problem.
      if (scope.current === mine && !quiet) setTillLoaded("failed");
    }
    return null;
  }, []);

  const loadDevice = useCallback(async (inCompany: Company, inBranch: Branch): Promise<Result> => {
    const mine = scope.current;
    try {
      const answer = toDeviceState(await getPosDevice({ companyId: inCompany.id, branchId: inBranch.id, deviceId: await deviceId() }));
      if (scope.current === mine) setDevice(answer);
      return { ok: true };
    } catch (problem) {
      return { ok: false, problem: problemText(problem) };
    }
  }, []);

  const loadShift = useCallback(async (inCompany: Company, inBranch: Branch): Promise<Result> => {
    const mine = scope.current;
    try {
      const answer = await getPosShift({ companyId: inCompany.id, branchId: inBranch.id, deviceId: await deviceId() });
      if (scope.current === mine) {
        setShift(answer.shift);
        setIncoming(answer.incoming);
        setOutgoing(answer.outgoing ?? null);
        setDeviceShift(answer.deviceShift);
        setShiftLoaded("ready");
      }
      return { ok: true };
    } catch (problem) {
      // A shift already known open stays on screen, so the till keeps selling without internet.
      if (scope.current === mine) setShiftLoaded((current) => (current === "ready" ? current : "failed"));
      return { ok: false, problem: problemText(problem) };
    }
  }, []);

  const openBranch = (inCompany: Company, next: Branch | null) => {
    scope.current += 1;
    setBranch(next);
    setDevice(DEVICE_UNKNOWN);
    if (next) void loadDevice(inCompany, next);
    setShift(null);
    setIncoming(null);
    setOutgoing(null);
    setDeviceShift(null);
    setShiftLoaded("loading");
    if (next) void loadShift(inCompany, next);
    setTill(null);
    setReport(null);
    clearOrder();
    setLastSale(null);
    if (next) void loadTill(inCompany, next);
  };

  const loadBranches = async (next: Company) => {
    const mine = scope.current;
    setBranchesLoaded("loading");
    try {
      const { branches: list } = await listPosBranches({ companyId: next.id });
      if (scope.current !== mine) return;
      setBranches(list);
      setBranchesLoaded("ready");
      // A user with one branch opens it directly.
      if (list.length === 1 && list[0]) openBranch(next, list[0]);
    } catch {
      if (scope.current === mine) setBranchesLoaded("failed");
    }
  };

  const openCompany = (next: Company | null) => {
    scope.current += 1;
    setCompany(next);
    setBranches([]);
    setBranch(null);
    setDevice(DEVICE_UNKNOWN);
    setShift(null);
    setIncoming(null);
    setOutgoing(null);
    setDeviceShift(null);
    setShiftLoaded("loading");
    setTill(null);
    setReport(null);
    clearOrder();
    setLastSale(null);
    if (next) void loadBranches(next);
  };

  const setLines = (change: (lines: OrderLine[]) => OrderLine[]) =>
    setOrder((current) => {
      const lines = change(current.lines);
      // An emptied order is a new order: Customer Details is asked again with its first item.
      if (lines.length === 0) setCustomerAsked(false);
      return { ...current, lines };
    });
  const inOrder = (id: string) => order.lines.find((line) => line.id === id)?.quantity ?? 0;
  const failed = (error: unknown): Result => ({ ok: false, problem: problemText(error) });

  const value: PosState = {
    user,
    company,
    branch,
    isAdmin,
    newOrder() {
      const previous = { order, customerAsked };
      clearOrder();
      return () => {
        setOrder(previous.order);
        setCustomerAsked(previous.customerAsked);
      };
    },
    companies,
    branches,
    branchesLoaded,
    tillLoaded,
    products,
    promotions,
    discountOptions: till?.discountOptions ?? [],
    tables: till?.tables ?? [],
    settings,
    order,
    totals,
    customerAsked,
    heldOrders: till?.heldOrders ?? [],
    report,
    lastSale,
    device,
    async checkDevice() {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      return loadDevice(company, branch);
    },
    async registerDevice(licenseKey, name) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      const mine = scope.current;
      try {
        const answer = toDeviceState(
          await registerPosDevice({ companyId: company.id, branchId: branch.id, deviceId: await deviceId(), licenseKey: licenseKey.trim(), name: name.trim(), platform: DEVICE_PLATFORM }),
        );
        if (scope.current === mine) setDevice(answer);
        return { ok: true };
      } catch (problem) {
        return failed(problem);
      }
    },
    shift,
    shiftLoaded,
    async checkShift() {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      return loadShift(company, branch);
    },
    incoming,
    outgoing,
    async takeBackHandover(shiftId) {
      if (!company || !branch) return { ok: false, problem: "Choose a branch first." };
      const mine = scope.current;
      try {
        const reopened = await takeBackPosHandover({ companyId: company.id, branchId: branch.id, shiftId, deviceId: await deviceId() });
        if (scope.current === mine) {
          setShift(reopened);
          setOutgoing(null);
          setShiftLoaded("ready");
        }
        return { ok: true };
      } catch (problem) {
        // The next cashier confirmed the cash, or someone opened a shift on this till, since this till last asked.
        if (problemCode(problem) === "handover_changed" || problemCode(problem) === "device_shift_open") void loadShift(company, branch);
        return failed(problem);
      }
    },
    deviceShift,
    async openShifts() {
      if (!company) return { ok: false, problem: "Open a branch first." };
      try {
        return { ok: true, branches: (await listPosOpenShifts({ companyId: company.id })).branches };
      } catch (problem) {
        return { ok: false, problem: problemText(problem) };
      }
    },
    async forceShift(shiftId, inBranchId) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        return { ok: true, shift: await getPosForceShift({ companyId: company.id, branchId: inBranchId ?? branch.id, shiftId }) };
      } catch (problem) {
        return { ok: false, problem: problemText(problem) };
      }
    },
    async forceCloseShift(shiftId, countedCash, note, handover, inBranchId) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        const closed = await forceClosePosShift({ companyId: company.id, branchId: inBranchId ?? branch.id, shiftId, countedCash, handover, ...(note.trim() ? { note: note.trim() } : {}) });
        // The device is free again once its shift is closed.
        void loadShift(company, branch);
        return { ok: true, shift: closed };
      } catch (problem) {
        // The cashier came back and closed it, or another manager did.
        if (problemCode(problem) === "shift_not_open") void loadShift(company, branch);
        return { ok: false, problem: problemText(problem) };
      }
    },
    async findReturnSale(invoiceNumber) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        const { sale } = await findPosReturnSale({ companyId: company.id, branchId: branch.id, invoiceNumber: invoiceNumber.trim() });
        if (!sale) return { ok: true, sale: null };
        const { customerName, ...rest } = sale;
        return { ok: true, sale: { ...rest, ...(customerName ? { customerName } : {}) } };
      } catch (problem) {
        return { ok: false, problem: problemText(problem) };
      }
    },
    async returnSale(input) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        const saved = await returnPosSale({ companyId: company.id, branchId: branch.id, ...input, reason: input.reason.trim(), note: input.note.trim() });
        // Cash given back comes off the shift's cash.
        void loadShift(company, branch);
        return { ok: true, saved };
      } catch (problem) {
        if (problemCode(problem) === "shift_not_open") void loadShift(company, branch);
        return { ok: false, problem: problemCode(problem) === "shift_not_open" ? "Open your shift first. The cash you give back comes off your shift's cash." : problemText(problem) };
      }
    },
    async waitingHandovers() {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        return { ok: true, handovers: (await listPosHandovers({ companyId: company.id, branchId: branch.id })).handovers };
      } catch (problem) {
        return { ok: false, problem: problemText(problem) };
      }
    },
    async correctHandover(shiftId, amount, reason) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        return { ok: true, handover: await correctPosHandover({ companyId: company.id, branchId: branch.id, shiftId, amount, reason: reason.trim() }) };
      } catch (problem) {
        return { ok: false, problem: problemText(problem) };
      }
    },
    async openShift(openingCash, fromShiftId) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      const mine = scope.current;
      try {
        const opened = await openPosShift({ companyId: company.id, branchId: branch.id, openingCash, deviceId: await deviceId(), ...(fromShiftId ? { fromShiftId } : {}) });
        if (scope.current === mine) {
          setShift(opened);
          setIncoming(null);
          setShiftLoaded("ready");
        }
        return { ok: true };
      } catch (problem) {
        // The handover was confirmed or changed since this till last asked.
        if (problemCode(problem) === "handover_changed" || problemCode(problem) === "handover_amount" || problemCode(problem) === "handover_unconfirmed" || problemCode(problem) === "device_shift_open") void loadShift(company, branch);
        return failed(problem);
      }
    },
    async shiftPeople(forShiftId, inBranchId) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        return { ok: true, people: await getPosShiftPeople({ companyId: company.id, branchId: inBranchId ?? branch.id, ...(forShiftId ? { shiftId: forShiftId } : {}) }) };
      } catch (problem) {
        return { ok: false, problem: problemText(problem) };
      }
    },
    async closeShift(countedCash, note, handover) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      // Money already taken belongs to this shift: it is sent before the drawer is counted.
      if (waiting.total > 0) return { ok: false, problem: "Sales made without internet are still on this device. Send them before closing the shift." };
      if (order.lines.length > 0) return { ok: false, problem: "The current order still has items. Complete or hold it before closing the shift." };
      const mine = scope.current;
      try {
        const closed = await closePosShift({ companyId: company.id, branchId: branch.id, countedCash, handover, ...(note.trim() ? { note: note.trim() } : {}) });
        if (scope.current === mine) setShift(null);
        return { ok: true, shift: closed };
      } catch (problem) {
        // Closed on another device since this one last asked.
        if (problemCode(problem) === "shift_not_open") void loadShift(company, branch);
        return { ok: false, problem: problemText(problem) };
      }
    },
    async listShifts(range, own) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      try {
        const answer = await listPosShifts({ companyId: company.id, branchId: branch.id, from: range.from.toISOString(), to: range.to.toISOString(), onlyBranchId: branch.id, ...(own ? { own: "yes" as const } : {}) });
        return { ok: true, shifts: answer.shifts };
      } catch (problem) {
        return { ok: false, problem: problemText(problem) };
      }
    },
    offline,
    waitingSales: waiting.total,
    refusedSales: waiting.refused,
    sendingSales,
    sendWaitingSales: () => void sendWaiting(),
    async signIn(username, password) {
      const { error } = await supabase.auth.signInWithPassword({ email: signInEmail(username), password });
      if (error) {
        const wrong = /invalid login|invalid credentials/i.test(error.message);
        return { ok: false, problem: wrong ? "That username or password is not right." : "Can't reach the server. Check your connection and try again." };
      }
      try {
        const session = await getPosSession();
        setUser(session.user);
        setCompanies(session.companies);
        openCompany(session.companies.length === 1 ? (session.companies[0] ?? null) : null);
        return { ok: true };
      } catch (problem) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        return failed(problem);
      }
    },
    async changePassword(current, next) {
      const noServer = "Can't reach the server. Check your connection and try again.";
      const { data } = await supabase.auth.getSession();
      const email = data.session?.user.email;
      if (!user || !email) return { ok: false, problem: "Sign in again to change your password." };
      // The current password is checked by signing in with it again; only then is the new one saved.
      const check = await supabase.auth.signInWithPassword({ email, password: current });
      if (check.error) {
        const wrong = /invalid login|invalid credentials/i.test(check.error.message);
        return { ok: false, problem: wrong ? "The current password is not right." : noServer };
      }
      const saved = await supabase.auth.updateUser({ password: next });
      if (saved.error) {
        const message = saved.error.message;
        if (/different from the old|same.*password/i.test(message)) return { ok: false, problem: "The new password must be different from the current one." };
        if (/weak|at least|should contain|characters/i.test(message)) return { ok: false, problem: "That password is too weak. Use a longer one with letters and numbers." };
        return { ok: false, problem: /fetch|network/i.test(message) ? noServer : "The password could not be changed. Try again." };
      }
      return { ok: true };
    },
    async signOut() {
      let held = false;
      if (company && branch && order.lines.length > 0) {
        try {
          await holdPosOrder({ companyId: company.id, branchId: branch.id, draft: order });
          held = true;
        } catch {
          return { ok: false, problem: "The open order could not be put on hold, so you are still signed in. Try again." };
        }
      }
      scope.current += 1;
      setUser(null);
      setCompanies([]);
      openCompany(null);
      void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      return { ok: true, held };
    },
    chooseCompany(next) {
      if (user) openCompany(next);
    },
    chooseBranch(next) {
      if (company) openBranch(company, next);
    },
    async leaveBranch() {
      let held = false;
      if (company && branch && order.lines.length > 0) {
        try {
          await holdPosOrder({ companyId: company.id, branchId: branch.id, draft: order });
          held = true;
        } catch {
          return { ok: false, problem: "The open order could not be put on hold, so you are still in this branch. Try again." };
        }
      }
      if (companies.length > 1) openCompany(null);
      else if (company) {
        openBranch(company, null);
        void loadBranches(company);
      }
      return { ok: true, held };
    },
    reload() {
      if (company && branch) void loadTill(company, branch, till !== null);
      else if (company) void loadBranches(company);
    },
    async refreshMenu() {
      if (!company || !branch) return null;
      return (await loadTill(company, branch, till !== null))?.products ?? null;
    },
    stockLeft: (product) => stockLeft(product.stock, inOrder(product.id), settings.sellNegativeStock),
    canAdd: (product) => product.stock === null || settings.sellNegativeStock || product.stock - inOrder(product.id) > 0,
    add(product, pack) {
      // An order is taken only inside the cashier's open shift.
      if (!shift) return;
      setLines((lines) => {
        const existing = lines.find((line) => line.id === product.id);
        const had = existing?.quantity ?? 0;
        const limit = product.stock !== null && !settings.sellNegativeStock ? product.stock : Infinity;
        if (had >= limit) return lines;
        // A 1 + 1 offer brings its free one along, as far as the stock allows.
        const quantity = Math.min(had + 1 + freeUnitsDue(product, had + 1, promotions), limit);
        const packs = pack ? { packs: [...(existing?.packs ?? []), pack] } : {};
        if (existing) return lines.map((line) => (line === existing ? { ...line, quantity, ...packs } : line));
        return [...lines, { id: product.id, name: product.name, quantity, unitPrice: product.price, taxIncluded: product.isIncludeVat, ...packs }];
      });
    },
    setQuantity(id, quantity) {
      const product = products.find((item) => item.id === id);
      const stock = product?.stock ?? null;
      const limit = settings.sellNegativeStock || stock === null ? Infinity : stock;
      setLines((lines) => {
        const had = lines.find((line) => line.id === id)?.quantity ?? 0;
        // Without an open shift a line can be reduced or removed, never raised.
        if (!shift && quantity > had) return lines;
        // One more brings the offer's free one along; one less never does.
        const free = product && quantity > had ? freeUnitsDue(product, quantity, promotions) : 0;
        const allowed = Math.min(quantity + free, limit);
        return allowed <= 0 ? lines.filter((line) => line.id !== id) : lines.map((line) => (line.id === id ? withQuantity(line, allowed) : line));
      });
    },
    restore(line, index) {
      setLines((lines) => (lines.some((item) => item.id === line.id) ? lines : [...lines.slice(0, index), line, ...lines.slice(index)]));
    },
    setCustomer(customer) {
      if (!shift) return;
      setOrder(({ customerDiscountApplied: _applied, ...current }) => ({ ...current, customer: cleanCustomer(customer) }));
      setCustomerAsked(true);
    },
    setDiscount(discount) {
      setOrder(({ discount: _old, ...rest }) => (discount ? { ...rest, discount } : rest));
    },
    async hold() {
      if (!company || !branch || order.lines.length === 0) return { ok: false, problem: "Add an item before holding the order." };
      const mine = scope.current;
      try {
        const held = toHeldOrder(await holdPosOrder({ companyId: company.id, branchId: branch.id, draft: order }));
        if (scope.current !== mine) return { ok: true };
        setTill((current) => (current ? { ...current, heldOrders: [held, ...current.heldOrders] } : current));
        // The order leaves the till only once the server has it.
        clearOrder();
        return { ok: true };
      } catch (problem) {
        return failed(problem);
      }
    },
    async resume(id) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      if (order.lines.length > 0) return { ok: false, problem: "Hold or finish the open order first." };
      const mine = scope.current;
      const drop = () => setTill((current) => (current ? { ...current, heldOrders: current.heldOrders.filter((item) => item.id !== id) } : current));
      try {
        const held = toHeldOrder(await resumePosHeldOrder({ companyId: company.id, branchId: branch.id, orderId: id }));
        if (scope.current !== mine) return { ok: true };
        drop();
        const { id: _id, reference: _reference, total: _total, heldAt: _heldAt, ...draft } = held;
        setOrder(draft);
        // A resumed order already has its customer answer.
        setCustomerAsked(true);
        return { ok: true };
      } catch (problem) {
        // Another till resumed it first: it is gone from every list.
        if (problemCode(problem) === "not_found" && scope.current === mine) drop();
        return failed(problem);
      }
    },
    async completeSale({ method, given, reference }) {
      if (!user || !company || !branch || order.lines.length === 0) return { ok: false, problem: "Add an item before taking payment." };
      // No device sells until the admin approved it; the server refuses the sale as well.
      if (!deviceMaySell(device.status)) return { ok: false, problem: DEVICE_NOT_VERIFIED };
      // A cashier sells only inside their own open shift; the server refuses the sale as well.
      if (!shift) return { ok: false, problem: SHIFT_NOT_OPEN };
      if (!settings.enabledPaymentMethods.includes(method)) return { ok: false, problem: "This payment method is switched off for this branch." };
      const settled = settlePayment(method, totals.total, given);
      if (!settled.ok) return settled;
      if (attempt.current?.order !== order) attempt.current = { order, id: Crypto.randomUUID() };
      const mine = scope.current;
      const sold = order.lines;
      try {
        const saved = await checkoutPosOrder({
          companyId: company.id,
          branchId: branch.id,
          requestId: attempt.current.id,
          deviceId: await deviceId(),
          expectedTotal: totals.total,
          payment: { method, tendered: settled.tendered, ...(method === "bank_transfer" && reference.trim() ? { reference: reference.trim() } : {}) },
          draft: order,
        });
        if (scope.current !== mine) return { ok: true };
        const quantities = new Map(sold.map((line) => [line.id, line.quantity]));
        // The stock on screen follows the sale at once; the next refresh brings the server's count.
        setTill((current) =>
          current
            ? { ...current, products: current.products.map((product) => (product.stock === null ? product : { ...product, stock: product.stock - (quantities.get(product.id) ?? 0) })) }
            : current,
        );
        setLastSale(toSale(saved, branch.id));
        clearOrder();
        void loadTill(company, branch, true);
        return { ok: true };
      } catch (problem) {
        if (isNoConnection(problem)) {
          // No internet: the sale is kept on the phone under the same request id and sent later, so an
          // attempt that did reach the server is never saved twice.
          try {
            const made = offlineSale({
              requestId: attempt.current.id,
              invoiceNumber: await nextOfflineInvoice(branch.id),
              soldAt: new Date(),
              branchId: branch.id,
              cashierName: user.displayName,
              currency: settings.currency,
              customer: order.customer,
              lines: pricedLines,
              totals,
              discountName: order.discount?.name ?? "",
              payment: { method, tendered: settled.tendered, change: settled.change, reference: method === "bank_transfer" ? reference : "" },
            });
            await keepQueuedSale({ requestId: made.sale.id, companyId: company.id, branchId: branch.id, sale: made.payload });
            if (scope.current !== mine) return { ok: true };
            const quantities = new Map(sold.map((line) => [line.id, line.quantity]));
            setTill((current) =>
              current
                ? { ...current, products: current.products.map((product) => (product.stock === null ? product : { ...product, stock: product.stock - (quantities.get(product.id) ?? 0) })) }
                : current,
            );
            setOffline(true);
            setLastSale(made.sale);
            clearOrder();
            void countWaiting();
            return { ok: true };
          } catch {
            return { ok: false, problem: "This phone can't keep a sale without internet. Check the connection and try again." };
          }
        }
        // The admin removed this device since it last asked: show that instead of the payment step.
        if (problemCode(problem) === "device_not_verified") void loadDevice(company, branch);
        // The shift was closed on another device since this till last asked.
        if (problemCode(problem) === "shift_not_open") void loadShift(company, branch);
        // Prices, offers or stock differ from what this till last saw: bring them in for the next try.
        if (["price_changed", "insufficient_stock", "invalid_payment"].includes(problemCode(problem))) void loadTill(company, branch, true);
        return failed(problem);
      }
    },
    async saveSettings(next) {
      if (!company || !branch || !isAdmin || !till) return { ok: false, problem: "Only the company's admin can change settings." };
      const mine = scope.current;
      const turn = (settingsSave.current += 1);
      const before = till.settings;
      // The switch moves at once; a refused save puts it back.
      setTill((current) => (current ? { ...current, settings: next } : current));
      try {
        const saved = toSettings(await savePosSettings({ companyId: company.id, branchId: branch.id, ...next }));
        if (scope.current === mine && settingsSave.current === turn) setTill((current) => (current ? { ...current, settings: saved } : current));
        return { ok: true };
      } catch (problem) {
        if (scope.current === mine && settingsSave.current === turn) setTill((current) => (current ? { ...current, settings: before } : current));
        return failed(problem);
      }
    },
    async changeStock({ productId, type, quantity, reason, note }) {
      const product = products.find((item) => item.id === productId);
      if (!company || !branch || !isAdmin || !product || product.stock === null) return { ok: false, problem: "Only the company's admin can change stock." };
      const problem = stockProblem({ type, quantity, stock: product.stock, reason, note });
      if (problem || quantity === null) return { ok: false, problem: problem ?? "Enter a quantity above zero." };
      const mine = scope.current;
      try {
        const saved = await changePosStock({ companyId: company.id, branchId: branch.id, type, productId, quantity, reason: type === "stock_out" ? reason : "", note: type === "stock_out" ? note.trim() : "" });
        if (scope.current !== mine) return { ok: true };
        if (saved.stockAfter !== null) {
          const after = saved.stockAfter;
          setTill((current) => (current ? { ...current, products: current.products.map((item) => (item.id === productId ? { ...item, stock: after } : item)) } : current));
        } else void loadTill(company, branch, true);
        return { ok: true };
      } catch (failure) {
        return failed(failure);
      }
    },
    async loadReport(range, onlyBranchId) {
      if (!company || !branch) return { ok: false, problem: "Open a branch first." };
      const mine = scope.current;
      try {
        const next = toReport(
          await getPosReport({ companyId: company.id, branchId: branch.id, from: range.from.toISOString(), to: range.to.toISOString(), ...(onlyBranchId ? { onlyBranchId } : {}), ...reportDays(range) }),
        );
        if (scope.current === mine) setReport(next);
        return { ok: true };
      } catch (problem) {
        return failed(problem);
      }
    },
  };

  return <PosContext.Provider value={value}>{children}</PosContext.Provider>;
}

export function usePos(): PosState {
  const value = useContext(PosContext);
  if (!value) throw new Error("usePos needs PosProvider");
  return value;
}
