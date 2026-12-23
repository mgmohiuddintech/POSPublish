import { mayManageCatalog } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, ChevronDown, CircleAlert, ImagePlus, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { SelectField, TextField } from "@/components/beanz/field";
import { ExportExcelButton } from "@/components/beanz/export-excel-button";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  errorMessage,
  isApiError,
  posApi,
  type Branch,
  type Catalog,
  type CatalogRecord,
  type ItemSave,
  type Company,
  type PromotionRule,
  type Session,
} from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { CATALOG_KIND_LABELS, catalogRecordProblem, itemSaveProblem, itemsUnderGroups, matchesSearch } from "@/pos/catalog";
import { masterExportFilename, masterExportRows } from "@/pos/master-export";
import { REGULAR_VARIANT, VARIANTS_MAX, menuTiles, sharedItemName, variantLabel } from "@/pos/variants";
import { companyLogoProblem } from "@/pos/company";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

type Kind = CatalogRecord["kind"];
const TABS: { kind: Kind; label: string }[] = [
  { kind: "item", label: "Items" },
  { kind: "group", label: "Groups" },
  { kind: "discount", label: "Discounts" },
  { kind: "offer", label: "Offers" },
  { kind: "table", label: "Tables" },
  { kind: "customer", label: "Customers" },
  { kind: "platform", label: "Platforms" },
];
const isKind = (value: unknown): value is Kind => TABS.some((tab) => tab.kind === value);

export const Route = createFileRoute("/catalog")({
  validateSearch: (search: Record<string, unknown>): { tab?: Kind; q?: string } => {
    const tab = search["tab"];
    const q = search["q"];
    return { ...(isKind(tab) ? { tab } : {}), ...(typeof q === "string" && q !== "" ? { q } : {}) };
  },
  head: () => ({
    meta: [
      { title: "Menu and data · BeanzPOS" },
      { name: "description", content: "Manage items, groups, discounts, offers, tables, customers and delivery platforms." },
      { property: "og:title", content: "Menu and data · BeanzPOS" },
      { property: "og:description", content: "Manage items, groups, discounts, offers, tables, customers and delivery platforms." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CatalogPage,
});

function CatalogPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  const navigate = useNavigate();
  // Permissions: the screen opens for anyone who may manage at least one kind of record on it.
  const isAdmin = TABS.some((tab) => mayManageCatalog(tab.kind, company));

  useEffect(() => {
    if (allowed && !isAdmin) void navigate({ to: "/pos", replace: true });
  }, [allowed, isAdmin, navigate]);

  if (!allowed || !isAdmin || !session || !company || !branch) return <FullScreenLoading />;
  return <CatalogScreen key={branch.id} session={session} company={company} branch={branch} />;
}

type Form = Record<string, string | boolean>;
type FieldDef = {
  key: string;
  label: string;
  type: "text" | "number" | "select" | "check" | "area";
  options?: { value: string; label: string }[];
  optional?: boolean;
  hint?: string;
  show?: (form: Form) => boolean;
};
/** One variant of an item as typed in the item's form; `key` only tells the rows apart. */
interface VariantRow {
  key: string;
  id: string | null;
  name: string;
  price: string;
  stock: string;
  code: string;
  /** The variant's own photo, when it has one. */
  imageUrl?: string;
}
const newVariant = (name: string, key: string): VariantRow => ({ key, id: null, name, price: "", stock: "", code: "" });

interface Row {
  id: string;
  name: string;
  detail: string;
  active: boolean;
  imageUrl?: string;
  /** The item's group, which the Items list is arranged by. */
  groupId?: string;
  /** Extra words the search also looks in, such as the Arabic name and the code. */
  find?: string;
  form: Form;
  /** An item's variants: the first is its default and cannot be deleted. */
  variants?: VariantRow[];
}

const text = (form: Form, key: string) => String(form[key] ?? "");
/** A blank number box is left for the save rules to refuse, except where blank means zero. */
const num = (form: Form, key: string, blank = Number.NaN) => {
  const value = text(form, key).trim();
  return value === "" ? blank : Number(value);
};
const on = (form: Form, key: string) => form[key] === true;
const ACTIVE: FieldDef = { key: "active", label: "Active", type: "check", hint: "Switch off to hide it without deleting." };
const ORDER: FieldDef = { key: "sortOrder", label: "Order", type: "number", optional: true, hint: "Lower numbers show first." };

function ruleText(rule: PromotionRule, itemName: (id: string) => string): string {
  if (rule.kind === "amount_off_order") {
    return `${rule.amount.toFixed(2)} off orders from ${rule.minOrder.toFixed(2)}`;
  }
  const scope =
    rule.scope.type === "all"
      ? "all items"
      : rule.scope.type === "category"
        ? rule.scope.category
        : itemName(rule.scope.productId);
  if (rule.kind === "percent_off") return `${rule.percent}% off ${scope}`;
  const extra = rule.percentOff === undefined ? "free" : `at ${rule.percentOff}% off`;
  return `Buy ${rule.buy}, get ${rule.free} ${extra} · ${scope}`;
}

function rowsFor(kind: Kind, catalog: Catalog): Row[] {
  const groupName = (id: string) => catalog.groups.find((group) => group.id === id)?.name ?? "No group";
  const itemName = (id: string) => catalog.items.find((item) => item.id === id)?.name ?? "Removed item";
  switch (kind) {
    case "group":
      return catalog.groups.map((group) => ({
        id: group.id,
        name: group.name,
        detail: `${catalog.items.filter((item) => item.groupId === group.id).length} items`,
        active: group.active,
        find: group.nameAr ?? "",
        form: { name: group.name, nameAr: group.nameAr ?? "", sortOrder: String(group.sortOrder), active: group.active },
      }));
    case "item":
      // One row per item: its variants (Regular, Large) are edited inside it.
      return menuTiles(catalog.items.map((item) => ({ ...item, category: item.groupId }))).flatMap((tile): Row[] => {
        const variants = [...tile.choices].sort((x, y) => (x.variantSort ?? 0) - (y.variantSort ?? 0));
        const item = variants[0];
        if (!item) return [];
        const picture = variants.find((variant) => variant.imageUrl)?.imageUrl;
        const vat = item.isIncludeVat ? "VAT included" : "VAT added on top";
        return [
          {
            id: item.id,
            name: sharedItemName(item),
            detail:
              variants.length === 1
                ? `${item.price.toFixed(2)} · ${vat}${item.code ? ` · ${item.code}` : ""}`
                : `${variants.length} variants: ${variants.map((variant) => `${variantLabel(variant)} ${variant.price.toFixed(2)}`).join(", ")} · ${vat}`,
            active: item.active,
            groupId: item.groupId,
            find: `${groupName(item.groupId)} ${variants.map((variant) => `${variant.name} ${variant.nameAr ?? ""} ${variant.code}`).join(" ")}`,
            ...(picture ? { imageUrl: picture } : {}),
            form: {
              name: sharedItemName(item),
              nameAr: (item.variantItem ? item.variantItemAr : "") || (item.nameAr ?? ""),
              groupId: item.groupId,
              isIncludeVat: item.isIncludeVat,
              description: item.description,
              ingredients: item.ingredients.join(", "),
              stockUnit: item.stockUnit,
              stockPerUnit: String(item.stockPerUnit),
              sortOrder: String(item.sortOrder),
              active: item.active,
            },
            variants: variants.map((variant) => ({
              key: variant.id,
              id: variant.id,
              name: variantLabel(variant),
              price: String(variant.price),
              stock: variant.stock === undefined ? "" : String(variant.stock),
              code: variant.code,
              ...(variant.imageUrl ? { imageUrl: variant.imageUrl } : {}),
            })),
          },
        ];
      });
    case "discount":
      return catalog.discounts.map((discount) => ({
        id: discount.id,
        name: discount.name,
        detail: discount.type === "percent" ? `${discount.value}% off the order` : `${discount.value.toFixed(2)} off the order`,
        active: discount.active,
        form: { name: discount.name, type: discount.type, value: String(discount.value), active: discount.active },
      }));
    case "offer":
      return catalog.offers.map((offer) => {
        const rule = offer.rule;
        const scope = rule.kind === "amount_off_order" ? { type: "all" as const } : rule.scope;
        return {
          id: offer.id,
          name: offer.name,
          detail: ruleText(rule, itemName),
          active: offer.active,
          form: {
            name: offer.name,
            ruleKind: rule.kind,
            percent: rule.kind === "percent_off" ? String(rule.percent) : "",
            buy: rule.kind === "buy_x_get_y" ? String(rule.buy) : "1",
            free: rule.kind === "buy_x_get_y" ? String(rule.free) : "1",
            percentOff: rule.kind === "buy_x_get_y" && rule.percentOff !== undefined ? String(rule.percentOff) : "",
            amount: rule.kind === "amount_off_order" ? String(rule.amount) : "",
            minOrder: rule.kind === "amount_off_order" ? String(rule.minOrder) : "",
            scopeType: scope.type,
            category: scope.type === "category" ? scope.category : "",
            productId: scope.type === "product" ? scope.productId : "",
            active: offer.active,
          },
        };
      });
    case "table":
      return catalog.tables.map((table) => ({
        id: table.id,
        name: table.name,
        detail: `Order ${table.sortOrder}`,
        active: table.active,
        form: { name: table.name, sortOrder: String(table.sortOrder), active: table.active },
      }));
    case "platform":
      return catalog.platforms.map((platform) => ({
        id: platform.id,
        name: platform.name,
        detail: platform.active ? "Offered at Checkout" : "Not offered at Checkout",
        active: platform.active,
        ...(platform.logoUrl ? { imageUrl: platform.logoUrl } : {}),
        form: { name: platform.name, sortOrder: String(platform.sortOrder), active: platform.active },
      }));
    case "customer":
      return catalog.customers.map((customer) => ({
        id: customer.id,
        name: customer.name,
        detail: [
          customer.mobile,
          customer.cardNumber ? `Card ${customer.cardNumber}` : "No card",
          customer.discountPercent > 0 ? `${customer.discountPercent}% discount` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        active: customer.active,
        form: {
          name: customer.name,
          mobile: customer.mobile,
          cardNumber: customer.cardNumber,
          discountPercent: String(customer.discountPercent),
          membershipLevel: customer.membershipLevel,
          loyaltyPoints: String(customer.loyaltyPoints),
          prepaidBalance: String(customer.prepaidBalance),
          active: customer.active,
        },
      }));
  }
}

function blankForm(kind: Kind, catalog: Catalog): Form {
  switch (kind) {
    case "group":
      return { name: "", nameAr: "", sortOrder: String(catalog.groups.length), active: true };
    case "table":
      return { name: "", sortOrder: String(catalog.tables.length), active: true };
    case "platform":
      return { name: "", sortOrder: String(catalog.platforms.length + 1), active: true };
    case "item":
      return {
        name: "",
        nameAr: "",
        groupId: catalog.groups[0]?.id ?? "",
        isIncludeVat: true,
        description: "",
        ingredients: "",
        stockUnit: "Piece",
        stockPerUnit: "1",
        sortOrder: String(catalog.items.length),
        active: true,
      };
    case "discount":
      return { name: "", type: "percent", value: "", active: true };
    case "offer":
      return {
        name: "",
        ruleKind: "percent_off",
        percent: "",
        buy: "1",
        free: "1",
        percentOff: "",
        amount: "",
        minOrder: "",
        scopeType: "all",
        category: catalog.groups[0]?.name ?? "",
        productId: catalog.items[0]?.id ?? "",
        active: true,
      };
    case "customer":
      return {
        name: "",
        mobile: "",
        cardNumber: "",
        discountPercent: "0",
        membershipLevel: "",
        loyaltyPoints: "0",
        prepaidBalance: "0",
        active: true,
      };
  }
}

const NAME_AR: FieldDef = { key: "nameAr", label: "Arabic name", type: "text", optional: true, hint: "Shown by the app in Arabic and on slips that print Arabic." };

function fieldsFor(kind: Kind, catalog: Catalog): FieldDef[] {
  const name: FieldDef = { key: "name", label: "Name", type: "text" };
  const groups = catalog.groups.map((group) => ({ value: group.id, label: group.name }));
  const groupNames = catalog.groups.map((group) => ({ value: group.name, label: group.name }));
  const items = catalog.items.map((item) => ({ value: item.id, label: item.name }));
  const scoped = (form: Form) => form["ruleKind"] !== "amount_off_order";
  switch (kind) {
    case "group":
      return [name, NAME_AR, ORDER, ACTIVE];
    case "table":
    case "platform":
      return [name, ORDER, ACTIVE];
    case "item":
      return [
        name,
        NAME_AR,
        { key: "groupId", label: "Group", type: "select", options: groups },
        {
          key: "isIncludeVat",
          label: "Include VAT",
          type: "check",
          hint: "Checked: the price contains VAT and the order shows it without adding it again. Unchecked: VAT is added on top.",
        },
        { key: "description", label: "Description", type: "area", optional: true },
        { key: "ingredients", label: "Ingredients", type: "text", optional: true, hint: "Separate with commas." },
        { key: "stockUnit", label: "Stock In unit", type: "text", hint: "What Stock In is entered in, such as Piece or Litre." },
        { key: "stockPerUnit", label: "Pieces added per unit", type: "number", hint: "Example: 1 Litre of tea adds 30." },
        ORDER,
        ACTIVE,
      ];
    case "discount":
      return [
        name,
        {
          key: "type",
          label: "Type",
          type: "select",
          options: [
            { value: "percent", label: "Percentage of the order" },
            { value: "amount", label: "Fixed amount" },
          ],
        },
        { key: "value", label: "Value", type: "number" },
        ACTIVE,
      ];
    case "offer":
      return [
        name,
        {
          key: "ruleKind",
          label: "Offer type",
          type: "select",
          options: [
            { value: "percent_off", label: "Percentage off items" },
            { value: "buy_x_get_y", label: "Buy some, get more (1 + 1)" },
            { value: "amount_off_order", label: "Amount off the order" },
          ],
        },
        { key: "percent", label: "Percentage off", type: "number", show: (form) => form["ruleKind"] === "percent_off" },
        { key: "buy", label: "Buy quantity", type: "number", show: (form) => form["ruleKind"] === "buy_x_get_y" },
        { key: "free", label: "Get quantity", type: "number", show: (form) => form["ruleKind"] === "buy_x_get_y" },
        {
          key: "percentOff",
          label: "Percentage off the extra items",
          type: "number",
          optional: true,
          hint: "Leave blank to give them free.",
          show: (form) => form["ruleKind"] === "buy_x_get_y",
        },
        { key: "amount", label: "Amount off", type: "number", show: (form) => form["ruleKind"] === "amount_off_order" },
        { key: "minOrder", label: "Smallest order", type: "number", show: (form) => form["ruleKind"] === "amount_off_order" },
        {
          key: "scopeType",
          label: "Applies to",
          type: "select",
          options: [
            { value: "all", label: "All items" },
            { value: "category", label: "One group" },
            { value: "product", label: "One item" },
          ],
          show: scoped,
        },
        { key: "category", label: "Group", type: "select", options: groupNames, show: (form) => scoped(form) && form["scopeType"] === "category" },
        { key: "productId", label: "Item", type: "select", options: items, show: (form) => scoped(form) && form["scopeType"] === "product" },
        ACTIVE,
      ];
    case "customer":
      return [
        name,
        { key: "mobile", label: "Mobile number", type: "text", optional: true },
        { key: "cardNumber", label: "Card number", type: "text", optional: true, hint: "The number of the customer's NFC card." },
        { key: "discountPercent", label: "Discount %", type: "number" },
        { key: "membershipLevel", label: "Membership level", type: "text", optional: true },
        { key: "loyaltyPoints", label: "Loyalty points", type: "number" },
        { key: "prepaidBalance", label: "Prepaid balance", type: "number" },
        ACTIVE,
      ];
  }
}

/** A blank stock box means the variant is not counted. */
function toItemSave(form: Form, variants: VariantRow[], removed: string[]): ItemSave {
  return {
    item: {
      name: text(form, "name"),
      nameAr: text(form, "nameAr"),
      groupId: text(form, "groupId"),
      isIncludeVat: on(form, "isIncludeVat"),
      description: text(form, "description"),
      ingredients: text(form, "ingredients").split(",").map((part) => part.trim()).filter(Boolean),
      stockUnit: text(form, "stockUnit"),
      stockPerUnit: num(form, "stockPerUnit"),
      sortOrder: num(form, "sortOrder", 0),
      active: on(form, "active"),
    },
    variants: variants.map((variant) => ({
      id: variant.id,
      name: variant.name.trim(),
      code: variant.code,
      price: variant.price.trim() === "" ? Number.NaN : Number(variant.price),
      stock: variant.stock.trim() === "" ? null : Number(variant.stock),
    })),
    removed,
  };
}

function toRecord(kind: Kind, id: string | null, form: Form): CatalogRecord {
  const name = text(form, "name");
  const active = on(form, "active");
  switch (kind) {
    case "group":
      return { kind, id, name, nameAr: text(form, "nameAr"), sortOrder: num(form, "sortOrder", 0), active };
    case "table":
    case "platform":
      return { kind, id, name, sortOrder: num(form, "sortOrder", 0), active };
    case "item":
      // An item is saved with its variants (`toItemSave`), never as a single record.
      throw new Error("An item is saved with its variants");
    case "discount":
      return { kind, id, name, type: form["type"] === "amount" ? "amount" : "percent", value: num(form, "value"), active };
    case "offer": {
      const scopeType = text(form, "scopeType");
      const scope =
        scopeType === "category"
          ? ({ type: "category", category: text(form, "category") } as const)
          : scopeType === "product"
            ? ({ type: "product", productId: text(form, "productId") } as const)
            : ({ type: "all" } as const);
      const ruleKind = text(form, "ruleKind");
      const percentOff = num(form, "percentOff");
      const rule: PromotionRule =
        ruleKind === "amount_off_order"
          ? { kind: "amount_off_order", amount: num(form, "amount"), minOrder: num(form, "minOrder") }
          : ruleKind === "buy_x_get_y"
            ? {
                kind: "buy_x_get_y",
                buy: num(form, "buy"),
                free: num(form, "free"),
                ...(Number.isNaN(percentOff) ? {} : { percentOff }),
                scope,
              }
            : { kind: "percent_off", percent: num(form, "percent"), scope };
      return { kind, id, name, rule, active };
    }
    case "customer":
      return {
        kind,
        id,
        name,
        mobile: text(form, "mobile"),
        cardNumber: text(form, "cardNumber"),
        discountPercent: num(form, "discountPercent", 0),
        membershipLevel: text(form, "membershipLevel"),
        loyaltyPoints: num(form, "loyaltyPoints", 0),
        prepaidBalance: num(form, "prepaidBalance", 0),
        active,
      };
  }
}

function ErrorNote({ error }: { error: unknown }) {
  if (!error || isApiError(error, "session_expired")) return null;
  return (
    <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
      <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{errorMessage(error)}</span>
    </div>
  );
}

function CatalogScreen({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const queryClient = useQueryClient();
  const navigate = Route.useNavigate();
  const { tab, q } = Route.useSearch();
  const tabs = TABS.filter((entry) => mayManageCatalog(entry.kind, company));
  const kind = tab && tabs.some((entry) => entry.kind === tab) ? tab : (tabs[0]?.kind ?? "item");
  // What is typed in the search box; the address keeps it, so a reload or a shared link shows the same list.
  const [search, setSearch] = useState(q ?? "");
  const changeSearch = (value: string) => {
    setSearch(value);
    void navigate({ to: ".", search: (prev) => ({ ...(prev.tab ? { tab: prev.tab } : {}), ...(value.trim() ? { q: value } : {}) }), replace: true });
  };
  /** Groups the admin closed on the Items list; a search opens every group that has a match. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{ id: string | null; form: Form; name: string; variants?: VariantRow[] } | null>(null);

  const catalog = useQuery({
    queryKey: ["catalog", session.user.id, company.id, branch.id],
    queryFn: () => posApi.listCatalog(session, company, branch),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(catalog.error);

  // POS, Stock and Offers each keep their own copy; all of them are refreshed after a change.
  const refresh = () => void queryClient.invalidateQueries();
  const label = CATALOG_KIND_LABELS[kind];

  let body;
  if (catalog.isPending) {
    body = <LoadingState label="Loading…" />;
  } else if (catalog.isError) {
    body = isApiError(catalog.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState tone="error" icon={<CircleAlert />} title="This couldn't be loaded" description={errorMessage(catalog.error)}>
        <Button className="h-12 px-5" onClick={() => void catalog.refetch()} disabled={catalog.isFetching}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else {
    const data = catalog.data;
    const all = rowsFor(kind, data);
    const searching = search.trim() !== "";
    const rows = all.filter((row) => matchesSearch(search, row.name, row.detail, row.find));
    const sections = kind === "item" ? itemsUnderGroups(data.groups, rows, searching) : [];
    const listLabel = TABS.find((entry) => entry.kind === kind)?.label ?? "";
    const edit = (row: Row) => setEditing({ id: row.id, form: row.form, name: row.name, ...(row.variants ? { variants: row.variants } : {}) });
    const needsGroup = kind === "item" && data.groups.length === 0;
    body = (
      <>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {kind === "table"
              ? `Tables of ${branch.name}. Use Change Branch on POS for another branch.`
              : kind === "customer"
                ? "Customers of the company. A card tap in Customer Details finds them by card number."
                : kind === "platform"
                  ? "Delivery platforms a customer can pay through. Only active ones are offered at Checkout."
                : "The same for every branch of the company."}
          </p>
          <div className="flex flex-wrap gap-2">
            {kind === "offer" ? null : (
              <ExportExcelButton sheet={listLabel} filename={masterExportFilename(listLabel, company.name)} rows={() => masterExportRows(kind, data)} disabled={all.length === 0} />
            )}
            <Button
              className="h-12 px-5"
              disabled={needsGroup}
              onClick={() => setEditing({ id: null, form: blankForm(kind, data), name: "" })}
            >
              <Plus /> Add {label.toLowerCase()}
            </Button>
          </div>
        </div>
        {needsGroup ? (
          <p className="mb-4 rounded-lg bg-muted px-3.5 py-3 text-sm text-muted-foreground">Add a group first; every item belongs to a group.</p>
        ) : null}
        {all.length > 0 || (kind === "item" && data.groups.length > 0) ? (
          <div className="relative mb-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => changeSearch(event.target.value)}
              aria-label={`Search ${listLabel.toLowerCase()}`}
              placeholder={kind === "item" ? "Search items by name, code or group" : `Search ${listLabel.toLowerCase()}`}
              autoComplete="off"
              className="h-12 w-full rounded-lg border border-input bg-background pl-11 pr-12 text-base text-foreground outline-hidden placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
            />
            {search ? (
              <button
                type="button"
                onClick={() => changeSearch("")}
                aria-label="Clear search"
                className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
              >
                <X className="size-5" />
              </button>
            ) : null}
          </div>
        ) : null}
        {searching ? (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            {rows.length === 0 ? `Nothing matches “${search.trim()}”.` : `${rows.length} of ${all.length} shown`}
          </p>
        ) : null}
        {kind === "item" ? (
          sections.length === 0 ? (
            searching ? null : (
              <p className="rounded-lg bg-muted px-3.5 py-6 text-center text-sm text-muted-foreground">Nothing here yet.</p>
            )
          ) : (
            <div className="space-y-4">
              {sections.map((section) => {
                const open = searching || !closed.has(section.id);
                const panel = `group-items-${section.id || "none"}`;
                return (
                  <section key={section.id || "none"} aria-label={section.name} className="overflow-hidden rounded-xl border border-border">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 bg-muted/60 pr-2">
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={panel}
                        disabled={searching}
                        onClick={() =>
                          setClosed((current) => {
                            const next = new Set(current);
                            if (next.has(section.id)) next.delete(section.id);
                            else next.add(section.id);
                            return next;
                          })
                        }
                        className="flex min-h-14 min-w-0 items-center gap-3 px-3.5 py-2 text-left focus-visible:ring-3 focus-visible:ring-ring"
                      >
                        <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform", open ? "" : "-rotate-90")} aria-hidden="true" />
                        <span className="truncate text-base font-bold text-foreground">{section.name}</span>
                        <span className="shrink-0 rounded-full bg-background px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                          {section.rows.length} {section.rows.length === 1 ? "item" : "items"}
                        </span>
                        {section.active ? null : (
                          <span className="shrink-0 rounded-full bg-background px-2.5 py-1 text-xs font-semibold text-muted-foreground">Off</span>
                        )}
                      </button>
                      {section.id ? (
                        <Button
                          variant="outline"
                          className="h-11 px-3"
                          aria-label={`Add item to ${section.name}`}
                          onClick={() => setEditing({ id: null, form: { ...blankForm("item", data), groupId: section.id }, name: "" })}
                        >
                          <Plus /> <span className="hidden sm:inline">Add item</span>
                        </Button>
                      ) : null}
                    </div>
                    {open ? (
                      section.rows.length === 0 ? (
                        <p id={panel} className="px-3.5 py-4 text-sm text-muted-foreground">
                          No items in this group yet.
                        </p>
                      ) : (
                        <ul id={panel} aria-label={`${section.name} items`} className="divide-y divide-border px-3.5">
                          {section.rows.slice(0, LIST_LIMIT).map((row) => (
                            <RecordRow key={row.id} row={row} picture onEdit={edit} />
                          ))}
                          {section.rows.length > LIST_LIMIT ? <MoreRows total={section.rows.length} /> : null}
                        </ul>
                      )
                    ) : null}
                  </section>
                );
              })}
            </div>
          )
        ) : rows.length === 0 ? (
          searching ? null : (
            <p className="rounded-lg bg-muted px-3.5 py-6 text-center text-sm text-muted-foreground">Nothing here yet.</p>
          )
        ) : (
          <ul aria-label={listLabel} className="divide-y divide-border">
            {rows.slice(0, LIST_LIMIT).map((row) => (
              <RecordRow key={row.id} row={row} picture={kind === "platform"} onEdit={edit} />
            ))}
            {rows.length > LIST_LIMIT ? <MoreRows total={rows.length} /> : null}
          </ul>
        )}
        {editing ? (
          <RecordDialog
            key={`${kind}-${editing.id ?? "new"}`}
            session={session}
            company={company}
            branch={branch}
            kind={kind}
            id={editing.id}
            initial={editing.form}
            {...(kind === "item" ? { initialVariants: editing.variants ?? [newVariant(REGULAR_VARIANT, "new-0")] } : {})}
            fields={fieldsFor(kind, data)}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              refresh();
            }}
            onPhoto={refresh}
          />
        ) : null}
      </>
    );
  }

  return (
    <FlowShell
      wide
      title="Menu and data"
      description={
        <>
          Items, groups, discounts, offers, tables and customers of{" "}
          <strong className="font-semibold text-foreground">{company.name}</strong>
        </>
      }
      actions={
        <Button asChild variant="outline" className="h-12 px-4">
          <Link to="/pos">
            <ArrowLeft /> <BackHomeLabel />
          </Link>
        </Button>
      }
    >
      <div role="tablist" aria-label="What to manage" className="mb-5 flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <Button
            key={tab.kind}
            role="tab"
            aria-selected={tab.kind === kind}
            variant={tab.kind === kind ? "default" : "outline"}
            className="h-12 px-4"
            onClick={() => {
              setEditing(null);
              setSearch("");
              void navigate({ to: ".", search: { tab: tab.kind }, replace: true });
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>
      {body}
    </FlowShell>
  );
}

/** One line of a list: picture, name, whether it is active, its details and Edit. */
/** Rows drawn at once in one list; a longer list is narrowed with the search box. */
const LIST_LIMIT = 200;

function MoreRows({ total }: { total: number }) {
  return (
    <li className="py-3 text-sm text-muted-foreground">
      Showing the first {LIST_LIMIT} of {total.toLocaleString()}. Type in the search box to find the others.
    </li>
  );
}

function RecordRow({ row, picture, onEdit }: { row: Row; picture: boolean; onEdit: (row: Row) => void }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        {picture ? (
          row.imageUrl ? (
            <img src={row.imageUrl} alt="" loading="lazy" className="size-14 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="size-14 shrink-0 rounded-lg bg-muted" aria-hidden="true" />
          )
        ) : null}
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold text-foreground">
            <span className="truncate">{row.name}</span>
            <span
              className={cn(
                "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold",
                row.active ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              {row.active ? "Active" : "Off"}
            </span>
          </p>
          <p className="truncate text-sm text-muted-foreground">{row.detail}</p>
        </div>
      </div>
      <Button variant="outline" className="h-11 px-4" onClick={() => onEdit(row)} aria-label={`Edit ${row.name}`}>
        <Pencil /> Edit
      </Button>
    </li>
  );
}

function RecordDialog({
  session,
  company,
  branch,
  kind,
  id,
  initial,
  initialVariants,
  fields,
  onClose,
  onSaved,
  onPhoto,
}: {
  session: Session;
  company: Company;
  branch: Branch;
  kind: Kind;
  id: string | null;
  initial: Form;
  /** An item's variants; left out for every other kind. */
  initialVariants?: VariantRow[];
  fields: FieldDef[];
  onClose: () => void;
  onSaved: () => void;
  onPhoto: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [variants, setVariants] = useState<VariantRow[]>(initialVariants ?? []);
  /** Saved variants taken off the list; they are deleted when the item is saved. */
  const [removed, setRemoved] = useState<string[]>([]);
  const added = useRef(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [photoProblem, setPhotoProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const variantFile = useRef<HTMLInputElement>(null);
  /** The saved variant whose photo is being chosen. */
  const photoFor = useRef<{ id: string; key: string } | null>(null);
  const label = CATALOG_KIND_LABELS[kind];

  const save = useMutation({
    mutationFn: (record: CatalogRecord | ItemSave) =>
      "variants" in record ? posApi.saveItem(session, company, branch, record) : posApi.saveCatalogRecord(session, company, branch, record),
    // The form closes only once the change is really saved.
    onSuccess: (_result, record) => {
      toast.success(`${("variants" in record ? record.item.name : record.name).trim()} has been saved.`);
      onSaved();
    },
  });
  const photo = useMutation({
    mutationFn: ({ file, variant }: { file: File; variant?: { id: string; key: string } }) => {
      const target = variant?.id ?? id;
      if (!target) throw new Error("Save the item first");
      return posApi.uploadItemPhoto(session, company, target, file, kind === "platform" ? "platform" : "item");
    },
    onSuccess: (_result, { file, variant }) => {
      toast.success(kind === "platform" ? "The logo has been saved." : "The photo has been saved.");
      // The chosen picture shows on its variant at once; the lists reload behind the form.
      if (variant) {
        const shown = URL.createObjectURL(file);
        setVariants((current) => current.map((entry) => (entry.key === variant.key ? { ...entry, imageUrl: shown } : entry)));
      }
      onPhoto();
    },
  });
  useExpireOnSessionError(save.error);
  useExpireOnSessionError(photo.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    if (kind === "item") {
      const input = toItemSave(form, variants, removed);
      const found = itemSaveProblem(input);
      setProblem(found);
      if (!found) save.mutate(input);
      return;
    }
    const record = toRecord(kind, id, form);
    const found = catalogRecordProblem(record);
    setProblem(found);
    if (!found) save.mutate(record);
  }
  const setVariant = (key: string, change: Partial<VariantRow>) => {
    setVariants((current) => current.map((variant) => (variant.key === key ? { ...variant, ...change } : variant)));
    setProblem(null);
  };

  const disabled = save.isPending;
  const set = (key: string, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
    setProblem(null);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{id ? `Edit ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}</DialogTitle>
          <DialogDescription>
            {kind === "table" ? `For ${branch.name}.` : `For ${company.name}.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* On a wide popup the boxes sit two in a row; long text boxes keep the full width. */}
          <div className="grid items-start gap-4 sm:grid-cols-2">
          {fields
            .filter((field) => !field.show || field.show(form))
            .map((field) => {
              const fieldId = `catalog-${field.key}`;
              if (field.type === "check") {
                return (
                  <label key={field.key} className="flex min-h-13 cursor-pointer items-center gap-3 rounded-lg border border-input px-3.5 py-2.5">
                    <input
                      type="checkbox"
                      className="size-6 shrink-0 accent-primary"
                      checked={on(form, field.key)}
                      disabled={disabled}
                      onChange={(event) => set(field.key, event.target.checked)}
                    />
                    <span>
                      <span className="block font-semibold text-foreground">{field.label}</span>
                      {field.hint ? <span className="block text-sm text-muted-foreground">{field.hint}</span> : null}
                    </span>
                  </label>
                );
              }
              if (field.type === "select") {
                return (
                  <SelectField
                    key={field.key}
                    id={fieldId}
                    label={field.label}
                    value={text(form, field.key)}
                    disabled={disabled}
                    onChange={(event) => set(field.key, event.target.value)}
                  >
                    {(field.options ?? []).map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectField>
                );
              }
              if (field.type === "area") {
                return (
                  <div key={field.key} className="space-y-1.5 sm:col-span-2">
                    <label htmlFor={fieldId} className="text-sm font-medium text-foreground">
                      {field.label}
                      <span className="font-normal text-muted-foreground"> (optional)</span>
                    </label>
                    <textarea
                      id={fieldId}
                      rows={3}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-base shadow-sm disabled:opacity-50"
                      value={text(form, field.key)}
                      disabled={disabled}
                      onChange={(event) => set(field.key, event.target.value)}
                    />
                  </div>
                );
              }
              return (
                <TextField
                  key={field.key}
                  id={fieldId}
                  label={field.label}
                  autoComplete="off"
                  inputMode={field.type === "number" ? "decimal" : undefined}
                  {...(field.optional ? { optional: true } : {})}
                  {...(field.hint ? { hint: field.hint } : {})}
                  value={text(form, field.key)}
                  disabled={disabled}
                  onChange={(event) => set(field.key, event.target.value)}
                />
              );
            })}
          </div>

          {kind === "item" ? (
            <fieldset className="space-y-3 rounded-lg border border-input px-3.5 py-3">
              <legend className="px-1 font-semibold text-foreground">Variants</legend>
              <p className="text-sm text-muted-foreground">
                Every item has one variant to start with. Add more for sizes or kinds, each with its own price and photo. Stock is the count at {branch.name}; leave it empty for a variant that is not counted. A photo is PNG, JPEG or WebP, up to 1 MB, and is saved as soon as you choose it; a new variant gets its photo after the item is saved.
              </p>
              <input
                ref={variantFile}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Variant photo file"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  const variant = photoFor.current;
                  if (!file || !variant) return;
                  const found = companyLogoProblem(file);
                  setPhotoProblem(found ? found.replace("logo", "photo") : null);
                  if (!found) photo.mutate({ file, variant });
                }}
              />
              <ul aria-label="Variants" className="space-y-3">
                {variants.map((variant, index) => {
                  const called = variant.name.trim() || `variant ${index + 1}`;
                  return (
                    <li key={variant.key} className="grid grid-cols-2 items-end gap-2 rounded-lg bg-muted p-2.5 sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <div className="col-span-2 space-y-1 sm:col-span-1">
                        <span className="block text-sm font-medium text-foreground">Photo</span>
                        <button
                          type="button"
                          aria-label={variant.imageUrl ? `Change photo of ${called}` : `Choose photo for ${called}`}
                          title={variant.id ? (variant.imageUrl ? "Change photo" : "Choose photo") : "Save the item first, then open it again to choose this variant's photo."}
                          disabled={disabled || photo.isPending || !variant.id}
                          onClick={() => {
                            if (!variant.id) return;
                            photoFor.current = { id: variant.id, key: variant.key };
                            variantFile.current?.click();
                          }}
                          className="flex size-11 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-input bg-background text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {variant.imageUrl ? <img src={variant.imageUrl} alt="" className="size-full object-cover" /> : <ImagePlus className="size-5" />}
                        </button>
                      </div>
                      <label className="col-span-2 space-y-1 sm:col-span-1">
                        <span className="text-sm font-medium text-foreground">Variant name</span>
                        <Input className="h-11 bg-background" autoComplete="off" value={variant.name} disabled={disabled} onChange={(event) => setVariant(variant.key, { name: event.target.value })} />
                      </label>
                      <label className="space-y-1">
                        <span className="text-sm font-medium text-foreground">Price</span>
                        <Input className="h-11 bg-background" inputMode="decimal" autoComplete="off" value={variant.price} disabled={disabled} onChange={(event) => setVariant(variant.key, { price: event.target.value })} />
                      </label>
                      <label className="space-y-1">
                        <span className="text-sm font-medium text-foreground">Stock</span>
                        <Input className="h-11 bg-background" inputMode="numeric" autoComplete="off" placeholder="Not counted" value={variant.stock} disabled={disabled} onChange={(event) => setVariant(variant.key, { stock: event.target.value })} />
                      </label>
                      <label className="space-y-1">
                        <span className="text-sm font-medium text-foreground">
                          Code <span className="font-normal text-muted-foreground">(optional)</span>
                        </span>
                        <Input className="h-11 bg-background" autoComplete="off" value={variant.code} disabled={disabled} onChange={(event) => setVariant(variant.key, { code: event.target.value })} />
                      </label>
                      {index === 0 ? (
                        <span className="flex h-11 items-center justify-center rounded-md px-2 text-xs font-semibold text-muted-foreground" title="The first variant can be changed but not deleted.">
                          Default
                        </span>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="size-11"
                          aria-label={`Delete ${called}`}
                          title={`Delete ${called}`}
                          disabled={disabled}
                          onClick={() => {
                            setVariants((current) => current.filter((entry) => entry.key !== variant.key));
                            if (variant.id) setRemoved((current) => [...current, variant.id as string]);
                            setProblem(null);
                          }}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Button
                type="button"
                variant="outline"
                className="h-11 px-4"
                disabled={disabled || variants.length >= VARIANTS_MAX}
                onClick={() => {
                  added.current += 1;
                  setVariants((current) => [...current, newVariant("", `added-${added.current}`)]);
                  setProblem(null);
                }}
              >
                <Plus /> Add variant
              </Button>
              {photoProblem ? <p className="text-sm font-medium text-destructive">{photoProblem}</p> : null}
              <ErrorNote error={photo.error} />
            </fieldset>
          ) : null}

          {kind === "platform" ? (
            <div className="space-y-1.5 rounded-lg border border-input px-3.5 py-3">
              <p className="font-semibold text-foreground">Platform logo</p>
              {id ? (
                <>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label="Platform logo file"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file) return;
                      const found = companyLogoProblem(file);
                      setPhotoProblem(found);
                      if (!found) photo.mutate({ file });
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 px-4"
                    disabled={photo.isPending}
                    onClick={() => fileInput.current?.click()}
                  >
                    {photo.isPending ? <Spinner /> : <ImagePlus />} Change logo
                  </Button>
                  <p className="text-sm text-muted-foreground">PNG, JPEG or WebP, up to 1 MB. It is saved as soon as you choose it.</p>
                  {photoProblem ? <p className="text-sm font-medium text-destructive">{photoProblem}</p> : null}
                  <ErrorNote error={photo.error} />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Add the platform first, then open it again with Edit to choose its logo.
                </p>
              )}
            </div>
          ) : null}

          {problem ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">{problem}</p>
          ) : null}
          <ErrorNote error={save.error} />
          <DialogFooter>
            <Button type="submit" disabled={disabled} aria-busy={disabled} className="h-12 w-full px-6 sm:w-auto">
              {disabled ? <><Spinner /> Saving…</> : `Save ${label.toLowerCase()}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
