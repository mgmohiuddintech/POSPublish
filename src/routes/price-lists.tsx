import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CircleAlert, Lock, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { SelectField, TextField } from "@/components/beanz/field";
import { SearchSelect } from "@/components/beanz/search-select";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  errorMessage,
  isApiError,
  posApi,
  type Company,
  type PriceList,
  type PriceListItem,
  type PriceListOverview,
  type Session,
} from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { mayOpen } from "@/pos/permissions";
import { PRICE_LIST_NAME_MAX, priceListNameProblem, typedPrice, type PriceListChoice } from "@/pos/price-lists";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

type Search = { tab?: "branches"; list?: string; q?: string; group?: string };

export const Route = createFileRoute("/price-lists")({
  validateSearch: (search: Record<string, unknown>): Search => {
    const text = (key: string) => {
      const value = search[key];
      return typeof value === "string" && value !== "" ? value : undefined;
    };
    const list = text("list");
    const q = text("q");
    const group = text("group");
    return {
      ...(search["tab"] === "branches" ? { tab: "branches" as const } : {}),
      ...(list ? { list } : {}),
      ...(q ? { q } : {}),
      ...(group ? { group } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Price Lists · BeanzPOS" },
      { name: "description", content: "Price lists and the price list each branch sells from." },
      { property: "og:title", content: "Price Lists · BeanzPOS" },
      { property: "og:description", content: "Price lists and the price list each branch sells from." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PriceListsPage,
});

function PriceListsPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company } = useSession();
  const navigate = useNavigate();
  const permitted = mayOpen("priceLists", company);

  useEffect(() => {
    if (allowed && !permitted) void navigate({ to: "/pos", replace: true });
  }, [allowed, permitted, navigate]);

  if (!allowed || !permitted || !session || !company) return <FullScreenLoading />;
  return <PriceListsScreen session={session} company={company} />;
}

const money = (value: number) => value.toFixed(2);

function PriceListsScreen({ session, company }: { session: Session; company: Company }) {
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const overviewKey = ["price-lists", session.user.id, company.id];
  const overview = useQuery({ queryKey: overviewKey, queryFn: () => posApi.listPriceLists(session, company), retry: false, staleTime: 0 });
  useExpireOnSessionError(overview.error);

  let body;
  if (overview.isPending) {
    body = <LoadingState label="Loading price lists…" />;
  } else if (overview.error || !overview.data) {
    body = isApiError(overview.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState tone="error" icon={<CircleAlert />} title="Price lists couldn't be loaded" description={errorMessage(overview.error)}>
        <Button className="h-12 px-5" disabled={overview.isFetching} onClick={() => void overview.refetch()}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else {
    const data = overview.data;
    body = (
      <Tabs
        value={search.tab ?? "lists"}
        onValueChange={(tab) => void navigate({ to: ".", search: ({ tab: _tab, ...rest }) => (tab === "branches" ? { ...rest, tab: "branches" as const } : rest), replace: true })}
      >
        <TabsList className="h-12">
          <TabsTrigger value="lists" className="h-10 px-4">Price lists</TabsTrigger>
          <TabsTrigger value="branches" className="h-10 px-4">Branch price lists</TabsTrigger>
        </TabsList>
        <TabsContent value="lists" className="mt-5">
          <ListsTab session={session} company={company} data={data} overviewKey={overviewKey} />
        </TabsContent>
        <TabsContent value="branches" className="mt-5">
          <BranchesTab session={session} company={company} data={data} overviewKey={overviewKey} />
        </TabsContent>
      </Tabs>
    );
  }

  return (
    <FlowShell
      wide
      title="Price Lists"
      description="The Default Price List holds every item. Make your own lists, then give each branch one as its Primary Price List."
      actions={
        <Button asChild variant="outline" className="h-12">
          <Link to="/pos">
            <ArrowLeft />
            <BackHomeLabel />
          </Link>
        </Button>
      }
    >
      {body}
    </FlowShell>
  );
}

type TabProps = { session: Session; company: Company; data: PriceListOverview; overviewKey: unknown[] };

function ListsTab({ session, company, data, overviewKey }: TabProps) {
  const navigate = Route.useNavigate();
  const { list: chosenId } = Route.useSearch();
  const [naming, setNaming] = useState<"new" | null>(null);
  const chosen = data.lists.find((list) => list.id === chosenId) ?? data.lists[0];

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div className="space-y-3">
        <ul aria-label="Price lists" className="flex flex-col gap-1">
          {data.lists.map((list) => (
            <li key={list.id}>
              <button
                type="button"
                aria-pressed={list.id === chosen?.id}
                onClick={() => void navigate({ to: ".", search: { list: list.id }, replace: true })}
                className={cn(
                  "min-h-14 w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-hidden",
                  list.id === chosen?.id ? "bg-accent text-accent-foreground" : "",
                )}
              >
                <span className="flex items-center gap-1.5 font-semibold">
                  <span className="truncate">{list.name}</span>
                  {list.isDefault ? <Lock aria-hidden className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                </span>
                <span className="block truncate text-sm text-muted-foreground">
                  {list.items === 1 ? "1 item" : `${list.items.toLocaleString("en")} items`}
                  {list.isDefault ? " · every item, automatic" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Button variant="outline" className="h-12 w-full" onClick={() => setNaming("new")}>
          <Plus /> New price list
        </Button>
      </div>
      {chosen ? <ListPanel key={chosen.id} session={session} company={company} data={data} list={chosen} overviewKey={overviewKey} /> : null}
      {naming ? (
        <NameDialog
          session={session}
          company={company}
          lists={data.lists}
          overviewKey={overviewKey}
          onClose={() => setNaming(null)}
          onSaved={(list) => void navigate({ to: ".", search: { list: list.id }, replace: true })}
        />
      ) : null}
    </div>
  );
}

function ListPanel({ session, company, data, list, overviewKey }: TabProps & { list: PriceList }) {
  const navigate = Route.useNavigate();
  const { q = "", group } = Route.useSearch();
  const queryClient = useQueryClient();
  const [text, setText] = useState(q);
  const [dialog, setDialog] = useState<"rename" | "delete" | "add" | null>(null);
  const groupId = data.groups.some((item) => item.id === group) ? group : undefined;

  // The typed search reaches the address a moment after typing stops, so each letter is not a request.
  useEffect(() => {
    if (text.trim() === q) return;
    const timer = setTimeout(() => void navigate({ to: ".", search: ({ q: _q, ...rest }) => (text.trim() ? { ...rest, q: text.trim() } : rest), replace: true }), 300);
    return () => clearTimeout(timer);
  }, [text, q, navigate]);

  const itemsKey = ["price-list-items", session.user.id, company.id, list.id, q, groupId ?? ""];
  const items = useQuery({
    queryKey: itemsKey,
    queryFn: () => posApi.listPriceListItems(session, company, list.id, { search: q, ...(groupId ? { groupId } : {}) }),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(items.error);
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["price-list-items", session.user.id, company.id] }),
      queryClient.invalidateQueries({ queryKey: overviewKey }),
      // The till's menu shows the branch's prices.
      queryClient.invalidateQueries({ queryKey: ["products"] }),
    ]);
  };

  const remove = useMutation({
    mutationFn: (item: PriceListItem) => posApi.removePriceListItem(session, company, list.id, item.productId),
    onSuccess: async (_done, item) => {
      await refresh();
      toast.success(`${item.name} is removed from ${list.name}. It sells at its Default price.`);
    },
    onError: (error) => {
      if (!isApiError(error, "session_expired")) toast.error(errorMessage(error));
    },
  });
  useExpireOnSessionError(remove.error);

  const filtered = q !== "" || groupId !== undefined;
  let rows;
  if (items.isPending) {
    rows = <LoadingState label="Loading items…" />;
  } else if (items.error || !items.data) {
    rows = isApiError(items.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState tone="error" icon={<CircleAlert />} title="The items couldn't be loaded" description={errorMessage(items.error)}>
        <Button className="h-12 px-5" disabled={items.isFetching} onClick={() => void items.refetch()}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (items.data.items.length === 0) {
    rows = (
      <MessageState
        icon={<Search />}
        title={filtered ? "No item matches" : "No items in this price list yet"}
        description={
          filtered
            ? "Try another name, code or group."
            : "Until you add items, a branch using this list sells everything at the Default prices."
        }
      >
        {!filtered && !list.isDefault ? (
          <Button className="h-12 px-5" onClick={() => setDialog("add")}>
            <Plus /> Add items
          </Button>
        ) : null}
      </MessageState>
    );
  } else {
    rows = (
      <>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Item</th>
                <th scope="col" className="px-3 py-2 font-semibold">Group</th>
                {list.isDefault ? null : <th scope="col" className="px-3 py-2 text-right font-semibold">Default price</th>}
                <th scope="col" className="px-3 py-2 font-semibold">{list.isDefault ? "Price" : "Price in this list"}</th>
                {list.isDefault ? null : <th scope="col" className="px-3 py-2"><span className="sr-only">Remove</span></th>}
              </tr>
            </thead>
            <tbody>
              {items.data.items.map((item) => (
                <tr key={item.productId} className="border-t">
                  <td className="px-3 py-2">
                    <span className="block font-medium">{item.name}</span>
                    {item.code ? <span className="block text-xs text-muted-foreground">{item.code}</span> : null}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{item.group}</td>
                  {list.isDefault ? null : <td className="px-3 py-2 text-right tabular-nums">{money(item.defaultPrice)}</td>}
                  <td className="px-3 py-2">
                    <PriceBox key={`${item.productId}:${item.price}`} session={session} company={company} list={list} item={item} onSaved={refresh} />
                  </td>
                  {list.isDefault ? null : (
                    <td className="px-3 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11"
                        aria-label={`Remove ${item.name}`}
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(item)}
                      >
                        <X />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted-foreground" role="status">
          {items.data.total > items.data.items.length
            ? `Showing the first ${items.data.items.length} of ${items.data.total.toLocaleString("en")} items. Search by name or code to find the others.`
            : items.data.total === 1
              ? "1 item"
              : `${items.data.total.toLocaleString("en")} items`}
        </p>
      </>
    );
  }

  return (
    <section aria-label={list.name} className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold">{list.name}</h2>
          <p className="text-sm text-muted-foreground">
            {list.isDefault
              ? "Every item is here by itself, and a new item is added with its price. It can't be deleted. Changing a price here changes the item's own price."
              : "A branch with this as its Primary Price List sells these items at these prices, and every other item at its Default price."}
          </p>
        </div>
        {list.isDefault ? null : (
          <div className="flex flex-wrap gap-2">
            <Button className="h-12" onClick={() => setDialog("add")}>
              <Plus /> Add items
            </Button>
            <Button variant="outline" className="h-12" onClick={() => setDialog("rename")}>
              <Pencil /> Rename
            </Button>
            <Button variant="outline" className="h-12" onClick={() => setDialog("delete")}>
              <Trash2 /> Delete
            </Button>
          </div>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="space-y-1.5">
          <label htmlFor="price-list-search" className="text-sm font-medium">Search items</label>
          <Input
            id="price-list-search"
            type="search"
            className="h-12 bg-background text-base md:text-base"
            placeholder="Name, code or barcode"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <SelectField
          id="price-list-group"
          label="Group"
          value={groupId ?? ""}
          onChange={(event) => void navigate({ to: ".", search: ({ group: _group, ...rest }) => (event.target.value ? { ...rest, group: event.target.value } : rest), replace: true })}
        >
          <option value="">All groups</option>
          {data.groups.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </SelectField>
      </div>
      {rows}
      {dialog === "rename" ? (
        <NameDialog session={session} company={company} lists={data.lists} list={list} overviewKey={overviewKey} onClose={() => setDialog(null)} onSaved={() => undefined} />
      ) : null}
      {dialog === "delete" ? (
        <DeleteDialog
          session={session}
          company={company}
          list={list}
          branches={data.branches.filter((branch) => branch.priceListId === list.id).map((branch) => branch.branchName)}
          onClose={() => setDialog(null)}
          onDeleted={async () => {
            await refresh();
            void navigate({ to: ".", search: {}, replace: true });
          }}
        />
      ) : null}
      {dialog === "add" ? (
        <AddItemsDialog session={session} company={company} data={data} list={list} onClose={() => setDialog(null)} onAdded={refresh} />
      ) : null}
    </section>
  );
}

/** One price, saved when the admin presses Enter or leaves the box. */
function PriceBox({
  session,
  company,
  list,
  item,
  onSaved,
}: {
  session: Session;
  company: Company;
  list: PriceList;
  item: PriceListItem;
  onSaved: () => Promise<void>;
}) {
  const [text, setText] = useState(money(item.price));
  const price = typedPrice(text);
  const save = useMutation({
    mutationFn: (value: number) => posApi.setPriceListPrice(session, company, list.id, item.productId, value),
    onSuccess: async (_done, value) => {
      await onSaved();
      toast.success(`${item.name}: ${money(value)} in ${list.name}.`);
    },
    onError: (error) => {
      if (!isApiError(error, "session_expired")) toast.error(errorMessage(error));
    },
  });
  useExpireOnSessionError(save.error);
  const commit = () => {
    if (price === null || price === item.price || save.isPending) return;
    save.mutate(price);
  };

  return (
    <div className="flex items-center gap-2">
      <Input
        aria-label={`Price of ${item.name}`}
        aria-invalid={price === null ? true : undefined}
        inputMode="decimal"
        className={cn("h-11 w-28 bg-background text-right text-base tabular-nums md:text-base", price === null && "border-destructive")}
        value={text}
        disabled={save.isPending}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      {save.isPending ? <Spinner /> : null}
      {price === null ? <span className="text-xs font-medium text-destructive">Enter a price of 0 or more.</span> : null}
    </div>
  );
}

function NameDialog({
  session,
  company,
  lists,
  list,
  overviewKey,
  onClose,
  onSaved,
}: {
  session: Session;
  company: Company;
  lists: PriceList[];
  list?: PriceList;
  overviewKey: unknown[];
  onClose: () => void;
  onSaved: (list: PriceList) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(list?.name ?? "");
  const [tried, setTried] = useState(false);
  const problem = priceListNameProblem(name, lists, list?.id);
  const save = useMutation({
    mutationFn: () => posApi.savePriceList(session, company, { name, ...(list ? { id: list.id } : {}) }),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: overviewKey });
      toast.success(list ? `Renamed to ${saved.name}.` : `${saved.name} is added. Now add its items.`);
      onSaved(saved);
      onClose();
    },
  });
  useExpireOnSessionError(save.error);

  return (
    <Dialog open onOpenChange={(open) => (open || save.isPending ? undefined : onClose())}>
      <DialogContent>
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            setTried(true);
            if (!problem && !save.isPending) save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{list ? "Rename price list" : "New price list"}</DialogTitle>
            <DialogDescription>
              {list ? "The prices in the list stay as they are." : "For example Riyadh Price List. It starts empty; you choose its items next."}
            </DialogDescription>
          </DialogHeader>
          <TextField
            id="price-list-name"
            label="Name"
            value={name}
            maxLength={PRICE_LIST_NAME_MAX}
            autoFocus
            disabled={save.isPending}
            error={tried && problem ? problem : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          {save.isError && !isApiError(save.error, "session_expired") ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {isApiError(save.error, "duplicate") ? "A price list with that name already exists." : errorMessage(save.error)}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-12 px-5" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="h-12 px-5" disabled={save.isPending}>
              {save.isPending ? <Spinner /> : null} {list ? "Save name" : "Add price list"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  session,
  company,
  list,
  branches,
  onClose,
  onDeleted,
}: {
  session: Session;
  company: Company;
  list: PriceList;
  branches: string[];
  onClose: () => void;
  onDeleted: () => Promise<void>;
}) {
  const remove = useMutation({
    mutationFn: () => posApi.deletePriceList(session, company, list.id),
    onSuccess: async () => {
      await onDeleted();
      toast.success(`${list.name} is deleted.`);
      onClose();
    },
  });
  useExpireOnSessionError(remove.error);

  return (
    <Dialog open onOpenChange={(open) => (open || remove.isPending ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {list.name}?</DialogTitle>
          <DialogDescription>
            The list and its {list.items === 1 ? "1 price" : `${list.items.toLocaleString("en")} prices`} are deleted and can't be brought back.
            {branches.length > 0 ? ` ${branches.join(", ")} will sell at the Default prices from then on.` : " No branch is using it."}
          </DialogDescription>
        </DialogHeader>
        {remove.isError && !isApiError(remove.error, "session_expired") ? (
          <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(remove.error)}</p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" className="h-12 px-5" disabled={remove.isPending} onClick={onClose}>
            Keep it
          </Button>
          <Button variant="destructive" className="h-12 px-5" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? <Spinner /> : <Trash2 />} Delete price list
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const WAYS = [
  { kind: "all", label: "Choose all", detail: "Every item of the company" },
  { kind: "group", label: "Choose with group", detail: "All items of one group" },
  { kind: "item", label: "Choose item", detail: "One item, found by name or code" },
] as const;

function AddItemsDialog({
  session,
  company,
  data,
  list,
  onClose,
  onAdded,
}: {
  session: Session;
  company: Company;
  data: PriceListOverview;
  list: PriceList;
  onClose: () => void;
  onAdded: () => Promise<void>;
}) {
  const [kind, setKind] = useState<PriceListChoice["kind"]>("all");
  const [groupId, setGroupId] = useState(data.groups[0]?.id ?? "");
  const [text, setText] = useState("");
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<PriceListItem | null>(null);
  const defaultList = data.lists.find((item) => item.isDefault);

  useEffect(() => {
    const timer = setTimeout(() => setTyped(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const found = useQuery({
    queryKey: ["price-list-items", session.user.id, company.id, defaultList?.id ?? "", typed, ""],
    queryFn: () => posApi.listPriceListItems(session, company, defaultList?.id ?? "", { search: typed }),
    enabled: kind === "item" && typed.length >= 2 && defaultList !== undefined,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(found.error);

  const choice: PriceListChoice | null =
    kind === "all" ? { kind } : kind === "group" ? (groupId ? { kind, groupId } : null) : picked ? { kind, productId: picked.productId } : null;
  const add = useMutation({
    mutationFn: (wanted: PriceListChoice) => posApi.addPriceListItems(session, company, list.id, wanted),
    onSuccess: async (added) => {
      await onAdded();
      toast.success(
        added === 0
          ? `Nothing new: those items are already in ${list.name}.`
          : `${added === 1 ? "1 item" : `${added.toLocaleString("en")} items`} added to ${list.name} at the Default price. Change the prices in the list.`,
      );
      onClose();
    },
  });
  useExpireOnSessionError(add.error);

  return (
    <Dialog open onOpenChange={(open) => (open || add.isPending ? undefined : onClose())}>
      <DialogContent>
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (choice && !add.isPending) add.mutate(choice);
          }}
        >
          <DialogHeader>
            <DialogTitle>Add items to {list.name}</DialogTitle>
            <DialogDescription>
              Each item is added at its Default price, ready for you to change. An item already in the list keeps its price.
            </DialogDescription>
          </DialogHeader>
          <fieldset className="grid gap-2 sm:grid-cols-3" disabled={add.isPending}>
            <legend className="sr-only">Which items</legend>
            {WAYS.map((way) => (
              <label
                key={way.kind}
                className={cn(
                  "flex min-h-16 cursor-pointer flex-col justify-center rounded-lg border px-3 py-2 has-focus-visible:ring-3 has-focus-visible:ring-ring",
                  kind === way.kind ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted",
                )}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <input type="radio" name="price-list-way" className="size-4 accent-primary" checked={kind === way.kind} onChange={() => setKind(way.kind)} />
                  {way.label}
                </span>
                <span className="text-sm text-muted-foreground">{way.detail}</span>
              </label>
            ))}
          </fieldset>
          {kind === "group" ? (
            <SelectField
              id="price-list-add-group"
              label="Group"
              value={groupId}
              disabled={add.isPending}
              error={data.groups.length === 0 ? "This company has no groups yet." : undefined}
              onChange={(event) => setGroupId(event.target.value)}
            >
              {data.groups.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </SelectField>
          ) : null}
          {kind === "item" ? (
            <div className="space-y-3">
              <TextField
                id="price-list-add-item"
                label="Find the item"
                type="search"
                placeholder="Name, code or barcode"
                value={text}
                disabled={add.isPending}
                hint="Type at least two letters or digits."
                onChange={(event) => {
                  setText(event.target.value);
                  setPicked(null);
                }}
              />
              {typed.length < 2 ? null : found.isPending ? (
                <LoadingState label="Searching…" />
              ) : found.error || !found.data ? (
                <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(found.error)}</p>
              ) : found.data.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">No item matches.</p>
              ) : (
                <ul aria-label="Matching items" className="max-h-64 space-y-1 overflow-y-auto rounded-lg border p-1">
                  {found.data.items.map((item) => (
                    <li key={item.productId}>
                      <button
                        type="button"
                        aria-pressed={picked?.productId === item.productId}
                        onClick={() => setPicked(item)}
                        className={cn(
                          "flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-3 py-1.5 text-left hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-hidden",
                          picked?.productId === item.productId ? "bg-accent text-accent-foreground" : "",
                        )}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{item.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{[item.code, item.group].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">{money(item.defaultPrice)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
          {add.isError && !isApiError(add.error, "session_expired") ? (
            <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(add.error)}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-12 px-5" disabled={add.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="h-12 px-5" disabled={!choice || add.isPending}>
              {add.isPending ? <Spinner /> : <Plus />} Add to price list
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BranchesTab({ session, company, data, overviewKey }: TabProps) {
  const queryClient = useQueryClient();
  const own = data.lists.filter((list) => !list.isDefault);
  const defaultName = data.lists.find((list) => list.isDefault)?.name ?? "Default Price List";
  const save = useMutation({
    mutationFn: (input: { branchId: string; branchName: string; listId: string | null }) =>
      posApi.setBranchPriceList(session, company, input.branchId, input.listId),
    onSuccess: async (_done, input) => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: overviewKey }), queryClient.invalidateQueries({ queryKey: ["products"] })]);
      const name = own.find((list) => list.id === input.listId)?.name;
      toast.success(
        name
          ? `${input.branchName} now sells from ${name}. Its tills show the new prices after they reload the menu.`
          : `${input.branchName} now sells at the Default prices.`,
      );
    },
    onError: (error) => {
      if (!isApiError(error, "session_expired")) toast.error(errorMessage(error));
    },
  });
  useExpireOnSessionError(save.error);

  if (data.branches.length === 0) {
    return <MessageState icon={<CircleAlert />} title="No branches yet" description="Add a branch on Branches first." />;
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Every branch has the {defaultName} by itself. Give a branch a Primary Price List and it sells from that one; an item the Primary
        Price List doesn't hold is sold at its Default price.
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="bg-muted text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">Branch</th>
              <th scope="col" className="px-3 py-2 font-semibold">Default price list</th>
              <th scope="col" className="px-3 py-2 font-semibold">Primary price list</th>
            </tr>
          </thead>
          <tbody>
            {data.branches.map((branch) => (
              <tr key={branch.branchId} className="border-t">
                <th scope="row" className="px-3 py-3 font-semibold">{branch.branchName}</th>
                <td className="px-3 py-3">
                  <span className="inline-flex items-center gap-1.5">
                    <Lock aria-hidden className="size-3.5 text-muted-foreground" /> {defaultName}
                  </span>
                  <span className="block text-xs text-muted-foreground">Automatic</span>
                </td>
                <td className="px-3 py-3">
                  <SearchSelect
                    aria-label={`Primary price list of ${branch.branchName}`}
                    className="h-12 max-w-xs bg-background text-base"
                    value={branch.priceListId ?? ""}
                    disabled={save.isPending}
                    onChange={(event) => save.mutate({ branchId: branch.branchId, branchName: branch.branchName, listId: event.target.value || null })}
                  >
                    <option value="">None (Default prices only)</option>
                    {own.map((list) => (
                      <option key={list.id} value={list.id}>{list.name}</option>
                    ))}
                  </SearchSelect>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {own.length === 0 ? (
        <p className="text-sm text-muted-foreground">You have no price lists of your own yet. Add one on the Price lists tab first.</p>
      ) : null}
    </div>
  );
}
