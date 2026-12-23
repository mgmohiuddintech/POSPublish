import { mayOpen } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, CircleAlert, CircleCheck, PackageMinus, PackagePlus, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { SelectField, TextField } from "@/components/beanz/field";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  errorMessage,
  isApiError,
  posApi,
  type Branch,
  type Company,
  type Product,
  type Session,
  type StockInRule,
  type StockTransaction,
} from "@/integrations/beanz";
import {
  STOCK_OUT_REASONS,
  STOCK_TYPE_LABELS,
  parseQuantity,
  stockInIncrease,
  stockOutProblem,
} from "@/pos/stock";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/stock")({
  head: () => ({
    meta: [
      { title: "Stock · BeanzPOS" },
      { name: "description", content: "Stock in and stock out for your branch." },
      { property: "og:title", content: "Stock · BeanzPOS" },
      { property: "og:description", content: "Stock in and stock out for your branch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: StockPage,
});

function StockPage() {
  // Same stage as the POS: signed in with a company and branch chosen.
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  const navigate = useNavigate();
  const permitted = mayOpen("stock", company);

  useEffect(() => {
    if (allowed && !permitted) void navigate({ to: "/pos", replace: true });
  }, [allowed, permitted, navigate]);

  if (!allowed || !permitted || !session || !company || !branch) return <FullScreenLoading />;
  return <StockScreen key={`${company.id}:${branch.id}`} ctx={{ session, company, branch }} />;
}

interface Ctx {
  session: Session;
  company: Company;
  branch: Branch;
}

const keyFor = (name: string, { session, company, branch }: Ctx) => [name, session.user.id, company.id, branch.id];

function StockScreen({ ctx }: { ctx: Ctx }) {
  const { session, company, branch } = ctx;
  const queryClient = useQueryClient();
  const options = { retry: false, staleTime: 0 } as const;
  const products = useQuery({
    queryKey: keyFor("products", ctx),
    queryFn: () => posApi.listProducts(session, company, branch),
    ...options,
  });
  const rules = useQuery({
    queryKey: keyFor("stock-in-rules", ctx),
    queryFn: () => posApi.listStockInRules(session, company, branch),
    ...options,
  });
  const transactions = useQuery({
    queryKey: keyFor("stock-transactions", ctx),
    queryFn: () => posApi.listStockTransactions(session, company, branch),
    ...options,
  });
  const queries = [products, rules, transactions];
  const failed = queries.find((query) => query.isError);
  useExpireOnSessionError(failed?.error ?? null);

  /** After a transaction is saved: the stock numbers and the list are read again from the server. */
  function refresh() {
    void queryClient.invalidateQueries({ queryKey: keyFor("products", ctx) });
    void queryClient.invalidateQueries({ queryKey: keyFor("stock-transactions", ctx) });
  }

  let body;
  if (failed) {
    body = isApiError(failed.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState
        tone="error"
        icon={<CircleAlert />}
        title="Stock couldn't be loaded"
        description={errorMessage(failed.error)}
      >
        <Button
          className="h-12 px-5"
          onClick={() => queries.forEach((query) => query.isError && void query.refetch())}
        >
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (!products.data || !rules.data || !transactions.data) {
    body = <LoadingState label="Loading stock…" />;
  } else {
    body = (
      <div className="space-y-8">
        <Tabs defaultValue="in">
          <TabsList className="grid h-auto w-full grid-cols-2">
            <TabsTrigger value="in" className="h-11 text-sm sm:text-base">
              Stock In
            </TabsTrigger>
            <TabsTrigger value="out" className="h-11 text-sm sm:text-base">
              Stock Out
            </TabsTrigger>
          </TabsList>
          <TabsContent value="in" className="pt-4">
            <StockInForm ctx={ctx} products={products.data} rules={rules.data} onSaved={refresh} />
          </TabsContent>
          <TabsContent value="out" className="pt-4">
            <StockOutForm ctx={ctx} products={products.data} onSaved={refresh} />
          </TabsContent>
        </Tabs>
        <TransactionList transactions={transactions.data} />
      </div>
    );
  }

  return (
    <FlowShell
      wide
      title="Stock"
      description={
        <>
          <strong className="font-semibold text-foreground">{company.name}</strong> · {branch.name}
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
      {body}
    </FlowShell>
  );
}

function Feedback({ error, saved }: { error: unknown; saved: string | null }) {
  if (error) {
    return (
      <p role="alert" className="flex items-start gap-2 text-sm font-medium text-destructive">
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span>{errorMessage(error)} Nothing was changed. Try again.</span>
      </p>
    );
  }
  if (saved) {
    return (
      <p role="status" className="flex items-start gap-2 text-sm font-medium text-foreground">
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>{saved}</span>
      </p>
    );
  }
  return null;
}

function SubmitRow({ children, feedback }: { children: ReactNode; feedback: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      {children}
      <div className="min-w-0">{feedback}</div>
    </div>
  );
}

function ProductOptions({ products }: { products: Product[] }) {
  const groups = new Map<string, Product[]>();
  for (const product of products) {
    groups.set(product.category, [...(groups.get(product.category) ?? []), product]);
  }
  return (
    <>
      <option value="">Choose an item…</option>
      {[...groups].map(([category, items]) => (
        <optgroup key={category} label={category}>
          {items.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name}
              {product.stock === undefined ? "" : ` (stock ${product.stock})`}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

function StockInForm({
  ctx,
  products,
  rules,
  onSaved,
}: {
  ctx: Ctx;
  products: Product[];
  rules: StockInRule[];
  onSaved: () => void;
}) {
  const [productId, setProductId] = useState("");
  const [amount, setAmount] = useState("");
  const [saved, setSaved] = useState<string | null>(null);

  const product = products.find((p) => p.id === productId);
  const rule = rules.find((r) => r.productId === productId);
  const quantity = parseQuantity(amount);
  const increase = quantity === null ? 0 : stockInIncrease(rule, quantity);

  const add = useMutation({
    mutationFn: () => posApi.stockIn(ctx.session, ctx.company, ctx.branch, { productId, quantity: quantity ?? 0 }),
    onSuccess: (done) => {
      setAmount("");
      setSaved(
        `${done.reference}: ${done.lines[0]?.name ?? "Item"} stock went up by ${done.stockChange ?? 0}` +
          (done.stockAfter === null ? "." : ` and is now ${done.stockAfter}.`),
      );
      onSaved();
    },
  });
  useExpireOnSessionError(add.error);

  function edited() {
    setSaved(null);
    add.reset();
  }

  let hint = "Choose the item that was made.";
  if (product && !rule) hint = "The server has no stock-in rule for this item yet.";
  else if (product && rule) {
    hint =
      increase > 0
        ? `${quantity} ${rule.unit} adds ${increase} to the stock.`
        : `1 ${rule.unit} adds ${rule.stockPerUnit} to the stock.`;
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (increase > 0 && !add.isPending) add.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          id="in-item"
          label="Item"
          value={productId}
          onChange={(event) => {
            setProductId(event.target.value);
            edited();
          }}
        >
          <ProductOptions products={products} />
        </SelectField>
        <TextField
          id="in-quantity"
          label={rule ? `Quantity made (${rule.unit})` : "Quantity made"}
          inputMode="decimal"
          placeholder="0"
          value={amount}
          disabled={!rule}
          onChange={(event) => {
            setAmount(event.target.value);
            edited();
          }}
        />
      </div>
      <p data-testid="stock-in-preview" className="rounded-lg bg-accent px-4 py-3 text-sm font-medium text-accent-foreground">
        {hint}
      </p>
      <SubmitRow feedback={<Feedback error={add.error} saved={saved} />}>
        <Button type="submit" className="h-12 px-6" disabled={increase <= 0 || add.isPending}>
          {add.isPending ? <Spinner /> : <PackagePlus />} Add Stock
        </Button>
      </SubmitRow>
    </form>
  );
}

function StockOutForm({
  ctx,
  products,
  onSaved,
}: {
  ctx: Ctx;
  products: Product[];
  onSaved: () => void;
}) {
  const [productId, setProductId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const product = products.find((p) => p.id === productId);
  const quantity = parseQuantity(amount, { whole: true });
  const problem = product
    ? stockOutProblem({ quantity, reason, note, stock: product.stock })
    : "Choose an item.";

  const remove = useMutation({
    mutationFn: () =>
      posApi.stockOut(ctx.session, ctx.company, ctx.branch, { productId, quantity: quantity ?? 0, reason, note }),
    onSuccess: (done) => {
      setAmount("");
      setReason("");
      setNote("");
      setTried(false);
      setSaved(
        `${done.reference}: removed ${Math.abs(done.stockChange ?? 0)} of ${done.lines[0]?.name ?? "the item"}` +
          (done.stockAfter === null ? "." : `. Stock is now ${done.stockAfter}.`),
      );
      onSaved();
    },
  });
  useExpireOnSessionError(remove.error);

  function edited() {
    setSaved(null);
    remove.reset();
  }

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        edited();
        if (!problem && !remove.isPending) remove.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          id="out-item"
          label="Item"
          value={productId}
          onChange={(event) => {
            setProductId(event.target.value);
            edited();
          }}
        >
          <ProductOptions products={products} />
        </SelectField>
        <TextField
          id="out-quantity"
          label="Quantity to remove"
          inputMode="numeric"
          placeholder="0"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
            edited();
          }}
        />
        <SelectField
          id="out-reason"
          label="Reason"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            edited();
          }}
        >
          <option value="">Choose a reason…</option>
          {STOCK_OUT_REASONS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </SelectField>
        <TextField
          id="out-note"
          label="Note"
          optional={reason !== "Other"}
          maxLength={200}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            edited();
          }}
        />
      </div>
      <SubmitRow
        feedback={
          tried && problem ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {problem}
            </p>
          ) : (
            <Feedback error={remove.error} saved={saved} />
          )
        }
      >
        <Button type="submit" className="h-12 px-6" disabled={remove.isPending}>
          {remove.isPending ? <Spinner /> : <PackageMinus />} Remove Stock
        </Button>
      </SubmitRow>
    </form>
  );
}

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function TransactionList({ transactions }: { transactions: StockTransaction[] }) {
  return (
    <section aria-labelledby="stock-transactions-title">
      <h2
        id="stock-transactions-title"
        className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase"
      >
        Stock transactions
      </h2>
      {transactions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No stock transactions yet for this branch.
        </p>
      ) : (
        <ul aria-label="Stock transactions" className="divide-y divide-border rounded-xl border border-border bg-background">
          {transactions.map((item) => (
            <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">
                  {STOCK_TYPE_LABELS[item.type]} <span className="font-normal text-muted-foreground">· {item.reference}</span>
                </p>
                <p className="text-sm text-foreground">
                  {item.lines.map((line) => `${line.name} ${line.quantity} ${line.unit}`).join(", ")}
                </p>
                {item.reason || item.note ? (
                  <p className="text-sm text-muted-foreground">
                    {[item.reason, item.note].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  {timeFormat.format(new Date(item.createdAt))} · {item.createdBy}
                </p>
              </div>
              {item.stockChange === null ? null : (
                <p className="text-right text-base font-bold whitespace-nowrap text-foreground">
                  {item.stockChange > 0 ? `+${item.stockChange}` : item.stockChange}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
