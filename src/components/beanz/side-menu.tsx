import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  Database,
  Receipt,
  Shield,
  BookOpen,
  Boxes,
  Building2,
  ChartNoAxesCombined,
  Clock,
  ClockAlert,
  FolderTree,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  ListChecks,
  Percent,
  Repeat,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Tag,
  Trophy,
  Undo2,
  ReceiptText,
  UserRound,
  UserRoundSearch,
  UserCog,
  UsersRound,
  Contact,
  BadgeDollarSign,
  type LucideIcon,
} from "lucide-react";
import { useState, type ComponentProps } from "react";

import { useBranding } from "@/branding/branding-provider";
import { BrandMark } from "@/components/beanz/brand";
import { CollectionCodeDialog } from "@/components/beanz/collection-code-dialog";
import { groupOpen, setGroupOpen, useMenuState } from "@/components/beanz/menu-state";
import { posApi, type Company, type Session } from "@/integrations/beanz";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { webSaleOn } from "@/pos/branding";
import { sideMenu, type SideMenuKey, type SideMenuLine, type SideMenuSection } from "@/pos/dashboard";
import { useSession } from "@/session/session-provider";
import { useSignOut } from "@/session/use-sign-out";

const ICONS: Record<Exclude<SideMenuKey, "home">, LucideIcon> = {
  users: UsersRound,
  permissions: ListChecks,
  settings: Settings,
  shiftClose: ClockAlert,
  openShifts: Clock,
  system: ShieldAlert,
  companyAdmins: UserCog,
  companies: Building2,
  branches: Store,
  groups: FolderTree,
  items: BookOpen,
  customers: Contact,
  priceLists: BadgeDollarSign,
  sales: ShoppingCart,
  invoices: ReceiptText,
  salesReturn: Undo2,
  offers: Tag,
  discounts: Percent,
  stock: Boxes,
  purchases: ShoppingBag,
  reportSales: ChartNoAxesCombined,
  reportShifts: Clock,
  reportItems: ListOrdered,
  reportTop: Trophy,
  reportCustomers: UserRoundSearch,
  reportReturns: ReceiptText,
  reportStock: ArrowUpDown,
};

const GROUP_ICONS: Record<Exclude<SideMenuSection["title"], "">, LucideIcon> = {
  Administrator: Shield,
  Master: Database,
  Transactions: Receipt,
  Reports: BarChart3,
};

/** One line of the side menu: an icon alone on a narrow screen, with its name beside it on a wide one. */
const LINE =
  "flex min-h-11 w-full items-center justify-center gap-3 rounded-lg px-2 text-left text-sm font-medium text-side-ink/75 transition-colors hover:bg-side-ink/10 hover:text-side-ink focus-visible:ring-3 focus-visible:ring-side-ink focus-visible:outline-hidden disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0";

/** Where the page is in the menu: a line is current only on its own tab of Menu or its own report. */
function isCurrent(line: SideMenuLine, pathname: string, search: Record<string, unknown>): boolean {
  if (pathname !== line.to) return false;
  if (line.to === "/catalog") return (search["tab"] ?? "item") === line.tab;
  if (line.to === "/reports") return (search["view"] ?? "sales") === line.view;
  if (line.to === "/invoices") return (search["kind"] ?? "sales") === line.kind;
  return true;
}

/** The group and line of the open screen, for the page's breadcrumb. */
export function useMenuPlace(): { section: string; label: string } | null {
  const { session, company, branch } = useSession();
  const { branding } = useBranding();
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const search = useRouterState({ select: (router) => router.location.search as Record<string, unknown> });
  if (!session || !company || !branch) return null;
  for (const section of sideMenu(company, session.user.systemAdmin === true, webSaleOn(branding))) {
    const line = section.lines.find((entry) => isCurrent(entry, pathname, search));
    if (line) return { section: section.title, label: line.label };
  }
  return null;
}

/** A menu line. Lines that open one tab of Menu or one report are current only on that tab or report. */
function MenuLink({ line, className, text, ...rest }: { line: SideMenuLine; className?: string; text: string } & Omit<ComponentProps<"a">, "className" | "href" | "children">) {
  const Icon = line.key === "home" ? LayoutDashboard : ICONS[line.key];
  const shared = {
    // What a dropdown hands its line (role, focus, close on click) goes on the link itself.
    ...(rest as object),
    "aria-label": line.label,
    title: line.label,
    className: cn(className, "data-[status=active]:bg-primary data-[status=active]:font-semibold data-[status=active]:text-primary-foreground data-[status=active]:shadow-sm"),
  };
  const inside = (
    <>
      <Icon aria-hidden="true" />
      <span className={text}>{line.label}</span>
    </>
  );
  if (line.to === "/catalog") return <Link to="/catalog" search={{ tab: line.tab }} {...shared}>{inside}</Link>;
  if (line.to === "/reports") return <Link to="/reports" search={{ view: line.view }} {...shared}>{inside}</Link>;
  if (line.to === "/invoices") return <Link to="/invoices" search={{ kind: line.kind }} {...shared}>{inside}</Link>;
  return <Link to={line.to} {...shared}>{inside}</Link>;
}

/** A manager sets up their own cash collection code here; the company's admin can also do it for them on Users. */
function MyCollectionCode({ session, company, className, text, button = false }: { session: Session; company: Company; className: string; text: string; button?: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const queryKey = ["collection-code", session.user.id, company.id];
  const state = useQuery({ queryKey, queryFn: () => posApi.collectionCode(session, company), retry: false, staleTime: 0 });
  return (
    <>
      {button ? (
        <Button variant="ghost" className={className} aria-label="My collection code" title="My collection code" onClick={() => setOpen(true)}>
          <ShieldCheck aria-hidden="true" />
          <span className={text}>My collection code</span>
        </Button>
      ) : (
        <button type="button" className={className} aria-label="My collection code" title="My collection code" onClick={() => setOpen(true)}>
          <ShieldCheck aria-hidden="true" />
          <span className={text}>My collection code</span>
        </button>
      )}
      {open ? (
        <CollectionCodeDialog
          session={session}
          company={company}
          person={{ id: session.user.id, name: session.user.displayName, ready: state.data?.ready === true }}
          onClose={() => setOpen(false)}
          onReady={() => void queryClient.invalidateQueries({ queryKey })}
        />
      ) : null}
    </>
  );
}

/**
 * The website's menu, down the left side of every screen once a company and branch are open: the
 * system logo and name on top, then groups that open and close. It folds to icons on a narrow
 * screen or from the top bar's menu button; the till keeps it to icons until the screen is very wide.
 */
export function SideMenu({ compact = false, brand = false, className }: { compact?: boolean; brand?: boolean; className?: string }) {
  const { session, company, branch, companyCount, branchCount } = useSession();
  const { signOut, changeCompany, changeBranch, signingOut } = useSignOut();
  const { branding, name } = useBranding();
  const { collapsed, groups } = useMenuState();
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const search = useRouterState({ select: (router) => router.location.search as Record<string, unknown> });
  if (!session || !company || !branch) return null;

  const sections = sideMenu(company, session.user.systemAdmin === true, webSaleOn(branding));
  // Each class is written out in full for the two widths the menu opens at.
  const pick = (folded: string, till: string, page: string) => (collapsed ? folded : compact ? till : page);
  const text = pick("hidden", "hidden min-w-0 flex-1 truncate 2xl:block", "hidden min-w-0 flex-1 truncate lg:block");
  const wideOnly = pick("hidden", "hidden 2xl:flex", "hidden lg:flex");
  const line = cn(LINE, pick("", "2xl:justify-start 2xl:px-3", "lg:justify-start lg:px-3"));
  const rule = "border-side-ink/10";

  return (
    <aside className={cn("bg-side-menu flex w-16 shrink-0 flex-col overflow-y-auto", pick("", "2xl:w-60", "lg:w-64"), className)}>
      {brand ? (
        <div className={cn("flex h-16 shrink-0 items-center justify-center gap-2.5 border-b px-3", rule, pick("", "2xl:justify-start 2xl:px-5", "lg:justify-start lg:px-5"))}>
          <BrandMark />
          <span data-testid="system-name" className={cn(text, "text-lg font-bold tracking-tight text-side-ink")}>
            {name}
          </span>
        </div>
      ) : null}
      <nav aria-label="Main menu" className="flex flex-col gap-1 p-2">
        <p aria-hidden="true" className={cn(pick("hidden", "hidden 2xl:block", "hidden lg:block"), "px-3 pt-3 pb-1 text-xs font-semibold tracking-widest text-side-ink/50 uppercase")}>
          Main menu
        </p>
        {sections.map((section) => {
          if (section.title === "") return section.lines.map((entry) => <MenuLink key={entry.key} line={entry} className={line} text={text} />);
          const title = section.title;
          const open = groupOpen(groups, title, section.lines.some((entry) => isCurrent(entry, pathname, search)));
          const GroupIcon = GROUP_ICONS[title];
          return (
            <div key={title} role="group" aria-label={title} className={cn("flex flex-col gap-1 border-t pt-1", rule, pick("", "2xl:border-t-0 2xl:pt-0", "lg:border-t-0 lg:pt-0"))}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setGroupOpen(title, !open)}
                className={cn(LINE, wideOnly, "justify-start px-3", open && "text-side-ink")}
              >
                <GroupIcon aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{title}</span>
                <ChevronDown aria-hidden="true" className={cn("size-4! transition-transform", open ? "rotate-180" : "")} />
              </button>
              {/* Folded to icons there are no group names, so every line stays in reach. */}
              <div className={cn("flex-col gap-1", open ? "flex" : pick("flex", "flex 2xl:hidden", "flex lg:hidden"), pick("", "2xl:pl-4", "lg:pl-4"))}>
                {section.lines.map((entry) => (
                  <MenuLink key={entry.key} line={entry} className={line} text={text} />
                ))}
              </div>
            </div>
          );
        })}
      </nav>
      <div role="group" aria-label="Account" className={cn("mt-auto flex flex-col gap-1 border-t p-2", rule)}>
        {company.role === "manager" ? <MyCollectionCode session={session} company={company} className={line} text={text} /> : null}
        {(companyCount ?? 0) > 1 ? (
          <button type="button" className={line} onClick={changeCompany} disabled={signingOut} aria-label="Change Company" title="Change Company">
            <Repeat aria-hidden="true" />
            <span className={text}>Change Company</span>
          </button>
        ) : null}
        {(branchCount ?? 0) > 1 ? (
          <button type="button" className={line} onClick={changeBranch} disabled={signingOut} aria-label="Change Branch" title="Change Branch">
            <ArrowLeftRight aria-hidden="true" />
            <span className={text}>Change Branch</span>
          </button>
        ) : null}
        <button type="button" className={line} onClick={signOut} disabled={signingOut} aria-label="Sign Out" title="Sign Out">
          <LogOut aria-hidden="true" />
          <span className={text}>Sign Out</span>
        </button>
      </div>
    </aside>
  );
}

const HEADER_BUTTON = "h-11 gap-1.5 px-2.5 text-sm font-semibold text-foreground";
const HEADER_TEXT = "hidden xl:inline";
const HEADER_ITEM = "min-h-11 cursor-pointer gap-3 px-3 text-sm [&_svg]:size-5 [&_svg]:shrink-0";

/**
 * The same menu laid along the top bar of the selling screen, which keeps the whole width for the
 * items and the order: the Dashboard, one button per group that drops its lines down, and the
 * user's own button with Change Company, Change Branch and Sign Out.
 */
export function HeaderMenu() {
  const { session, company, branch, companyCount, branchCount } = useSession();
  const { signOut, changeCompany, changeBranch, signingOut } = useSignOut();
  const { branding } = useBranding();
  if (!session || !company || !branch) return null;

  const sections = sideMenu(company, session.user.systemAdmin === true, webSaleOn(branding));
  return (
    <nav aria-label="Main menu" className="flex items-center gap-0.5">
      {sections.map((section) => {
        if (section.title === "")
          return section.lines.map((entry) => (
            <Button key={entry.key} asChild variant="ghost" className={HEADER_BUTTON}>
              <MenuLink line={entry} text={HEADER_TEXT} />
            </Button>
          ));
        const GroupIcon = GROUP_ICONS[section.title];
        return (
          <DropdownMenu key={section.title}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className={HEADER_BUTTON} aria-label={section.title} title={section.title}>
                <GroupIcon aria-hidden="true" />
                <span className={HEADER_TEXT}>{section.title}</span>
                <ChevronDown aria-hidden="true" className="hidden size-4 text-muted-foreground xl:block" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {section.lines.map((entry) => (
                <DropdownMenuItem key={entry.key} asChild className={HEADER_ITEM}>
                  <MenuLink line={entry} text="min-w-0 flex-1 truncate" />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
      {company.role === "manager" ? <MyCollectionCode button session={session} company={company} className={HEADER_BUTTON} text={HEADER_TEXT} /> : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className={cn(HEADER_BUTTON, "ml-1.5")} aria-label="Account" title={session.user.displayName}>
            <UserRound aria-hidden="true" />
            <span data-testid="active-user" className="hidden max-w-36 truncate md:inline">{session.user.displayName}</span>
            <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {(companyCount ?? 0) > 1 ? (
            <DropdownMenuItem className={HEADER_ITEM} onSelect={changeCompany} disabled={signingOut}>
              <Repeat aria-hidden="true" />
              Change Company
            </DropdownMenuItem>
          ) : null}
          {(branchCount ?? 0) > 1 ? (
            <DropdownMenuItem className={HEADER_ITEM} onSelect={changeBranch} disabled={signingOut}>
              <ArrowLeftRight aria-hidden="true" />
              Change Branch
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem className={HEADER_ITEM} onSelect={signOut} disabled={signingOut}>
            <LogOut aria-hidden="true" />
            Sign Out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

/** The open company's logo (the system's mark when it has none); a click opens the selling screen. */
export function CompanyLogoLink({ company }: { company: Company }) {
  return (
    <Link to="/pos" aria-label="Go to POS" title="POS" className="shrink-0 rounded-lg focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-hidden">
      {company.logoUrl ? (
        <img
          data-testid="company-logo"
          src={company.logoUrl}
          alt=""
          width={44}
          height={44}
          decoding="async"
          className="size-11 rounded-lg border border-border bg-white object-contain p-0.5"
        />
      ) : (
        <BrandMark />
      )}
    </Link>
  );
}
