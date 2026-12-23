import { findItems, isPharmacy, oneFound, packDetails, packExpired, type Pack } from "@/lib/pos/lookup";
import { Image } from "expo-image";
import { Redirect, Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useFocusEffect } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BottomBar } from "@/components/BottomBar";
import { LoadProblem, SkeletonTiles } from "@/components/Loading";
import { OrderPanel } from "@/components/OrderPanel";
import { Chip } from "@/components/Section";
import { VariantPicker } from "@/components/VariantPicker";
import { HeaderActions } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { tick } from "@/lib/haptics";
import { useCardsPerRow, useOrderBeside } from "@/lib/layout";
import { formatMoney, offerBadgeFor } from "@/lib/pos/money";
import { pictures, usePictures } from "@/lib/pos/picture-store";
import { shownPicture, syncDue } from "@/lib/pos/pictures";
import { pictureUri } from "@/lib/pos/till";
import { deviceShiftLine, keptOut, MANAGER_NO_SHIFT, mayCollect, maySell } from "@/lib/pos/shift";
import { usePos } from "@/lib/pos/store";
import type { Product } from "@/lib/pos/types";
import { fromPrice, hasChoices, menuTiles, tileMatches, type MenuTile } from "@/lib/pos/variants";
import { symbolProps } from "@/lib/symbols";
import { hairline, radius, space, useThemeColors } from "@/lib/theme";

const BAR_HEIGHT = 60;

export default function MenuScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const pos = usePos();
  const toast = useToast();
  // An order with items is put on hold before the user leaves; when that fails they stay signed in.
  const leave = (how: "signOut" | "leaveBranch" = "signOut") => {
    void pos[how]().then((result) => {
      if (!result.ok) toast.show({ message: result.problem });
      else if (result.held) toast.show({ message: "The open order was put on hold." });
    });
  };
  const { saved, running } = usePictures();
  // On a wide screen the current order stays open on the right; on a phone it is a screen of its own.
  const orderWidth = useOrderBeside();
  // The branch says how many cards sit in a row; a narrow phone shows as many of them as fit.
  const { columns, width } = useCardsPerRow(pos.settings.cardsPerRow, 104, space.item, space.inset, orderWidth);
  /** The open group; null shows every item, or the group cards when the branch opens on groups. */
  const [group, setGroup] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // The menu's buttons: the choices of one item (M, L) share one button.
  const tiles = useMemo(() => menuTiles(pos.products), [pos.products]);
  /** The item whose choices are listed; null when none is open. */
  const [choosing, setChoosing] = useState<MenuTile<Product> | null>(null);
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; count: number; photos: string[] }>();
    for (const tile of tiles) {
      const category = tile.choices[0]?.category ?? "";
      const entry = map.get(category) ?? { name: category, count: 0, photos: [] };
      entry.count += 1;
      const uri = tile.choices.map((choice) => shownPicture(saved, pictureUri(choice.photo))).find(Boolean);
      if (uri && entry.photos.length < 4) entry.photos.push(uri);
      map.set(category, entry);
    }
    return [...map.values()];
  }, [tiles, saved]);
  const words = search.trim().toLowerCase();
  // A pharmacy sells by code: no item list, only what the typed or scanned code finds.
  const pharmacy = isPharmacy(pos.company?.businessType);
  const found = useMemo(() => (pharmacy ? findItems(pos.products, search) : null), [pharmacy, pos.products, search]);
  const shown = useMemo(
    (): MenuTile<Product>[] =>
      found
        ? // What a code finds is listed item by item, never folded into one button.
          found.items.map((product) => ({ key: product.id, name: product.name, nameAr: product.nameAr, choices: [product] }))
        : tiles.filter((tile) => (group === null || tile.choices[0]?.category === group) && tileMatches(tile, words)),
    [tiles, group, words, found],
  );

  // Coming back to the menu brings in what other tills changed: stock, held orders, prices.
  const reload = useRef(pos.reload);
  reload.current = pos.reload;
  const visits = useRef(0);
  useFocusEffect(
    useCallback(() => {
      visits.current += 1;
      if (visits.current > 1) reload.current();
    }, []),
  );

  const badges = useMemo(() => {
    const map = new Map<string, string>();
    for (const product of pos.products) {
      const badge = offerBadgeFor(product, pos.promotions);
      if (badge) map.set(product.id, badge);
    }
    return map;
  }, [pos.products, pos.promotions]);

  // The tiles keep one unchanging add function; it reads the newest order through this ref.
  const latest = useRef(pos);
  latest.current = pos;
  const notify = useRef(toast);
  notify.current = toast;
  const addItem = useCallback(
    (product: Product, pack?: Pack | null) => {
      tick();
      const now = latest.current;
      // Without an open shift the menu is only shown: nothing is added and no customer is asked for.
      if (!now.shift) {
        notify.current.show({ message: maySell(now.company?.role ?? "") ? "Open your shift before adding items." : MANAGER_NO_SHIFT });
        return;
      }
      // The first item of an order with no mobile number asks for Customer Details first; the item is added after.
      if (now.order.lines.length === 0 && !now.customerAsked && now.order.customer.mobile === "") {
        router.push({ pathname: "/customer", params: { add: product.id, ...(pack ? { batch: pack.batch, expiry: pack.expiry } : {}) } });
        return;
      }
      now.add(product, pack);
      if (pack && packExpired(pack, new Date().toISOString().slice(0, 10))) notify.current.show({ message: `This pack expired on ${pack.expiry}.` });
    },
    [router],
  );
  // Every picture the till shows: the items' photos and the company's logo.
  const logoUri = pictureUri(pos.company?.logo);
  const pictureUris = useCallback(
    (products: readonly Product[]) => [...products.map((product) => pictureUri(product.photo)), logoUri].filter((uri): uri is string => Boolean(uri)),
    [logoUri],
  );
  // A picture not on the device yet is saved as soon as the menu arrives.
  useEffect(() => {
    if (pos.products.length > 0) void pictures.save(pictureUris(pos.products));
  }, [pos.products, pictureUris]);

  // A sync brings the newest menu, then downloads every picture again. The button reports the result; the
  // scheduled sync works quietly.
  const sync = useCallback(
    async (byHand: boolean) => {
      const products = await latest.current.refreshMenu();
      if (!products) {
        if (byHand) toast.show({ message: "The menu could not be refreshed. Check the internet and try again." });
        return;
      }
      const result = await pictures.save(pictureUris(products), true);
      if (!byHand) return;
      if (!result.ok) toast.show({ message: result.problem });
      else if (result.failed > 0) toast.show({ message: `${result.saved} pictures saved. ${result.failed} could not be downloaded.` });
      else toast.show({ message: `${result.saved} pictures saved on this device.` });
    },
    [pictureUris, toast],
  );
  // The schedule from Settings: checked twice a minute while the till is open. A sync that fails waits five
  // minutes before the next try.
  const lastTry = useRef(0);
  const tillOpen = pos.tillLoaded === "ready";
  useEffect(() => {
    if (!tillOpen) return;
    const check = () => {
      const now = Date.now();
      const { lastSync, every, running: busy } = pictures.state();
      if (busy || now - lastTry.current < 300_000 || !syncDue(lastSync, every, now)) return;
      lastTry.current = now;
      void sync(false);
    };
    void pictures.ready.then(check);
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [tillOpen, sync]);

  const aboutItem = useCallback((product: Product) => router.push({ pathname: "/item", params: { id: product.id } }), [router]);

  // A tile tapped in the pharmacy's list is the cashier's choice among several: it takes the scanned pack along
  // and empties the box for the next scan.
  const typed = useRef(search);
  typed.current = search;
  const pickItem = useCallback(
    (product: Product) => {
      if (!pharmacy) return addItem(product);
      addItem(product, packDetails(typed.current));
      setSearch("");
    },
    [pharmacy, addItem],
  );

  // A button with choices lists them; an item sold on its own goes straight onto the order.
  const pickTile = useCallback(
    (tile: MenuTile<Product>) => {
      const only = tile.choices[0];
      if (hasChoices(tile)) {
        tick();
        setChoosing(tile);
      } else if (only) pickItem(only);
    },
    [pickItem],
  );

  const lines = pos.order.lines;
  const currency = pos.settings.currency;
  const sellNegativeStock = pos.settings.sellNegativeStock;
  const { stockLeft, canAdd } = pos;
  // A tap changes one tile's number. The tiles take plain values and stay as they are unless their own values
  // change, so adding an item does not redraw the whole menu.
  const renderTile = useCallback(
    ({ item }: { item: MenuTile<Product> }) => {
      const only = hasChoices(item) ? null : (item.choices[0] ?? null);
      return (
        <ItemTile
          tile={item}
          width={width}
          onAdd={pickTile}
          onAbout={aboutItem}
          left={only ? stockLeft(only) : null}
          inOrder={item.choices.reduce((sum, choice) => sum + (lines.find((line) => line.id === choice.id)?.quantity ?? 0), 0)}
          blocked={item.choices.every((choice) => !canAdd(choice))}
          badge={item.choices.map((choice) => badges.get(choice.id)).find(Boolean) ?? null}
          picture={item.choices.map((choice) => shownPicture(saved, pictureUri(choice.photo))).find(Boolean)}
          currency={currency}
          sellNegativeStock={sellNegativeStock}
        />
      );
    },
    // stockLeft and canAdd read the order's lines and the branch's stock rule, which are listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, lines, badges, saved, currency, sellNegativeStock, pickTile, aboutItem],
  );

  if (!pos.user) return <Redirect href="/sign-in" />;
  if (!pos.company) return <Redirect href="/company" />;
  if (!pos.branch) return <Redirect href="/branch" />;
  // The previous cashier's shift is still open on this device: nobody else gets to the till until it is closed.
  // Only an admin or manager goes on, to force close it.
  const held = pos.shift ? null : pos.deviceShift;
  if (held && keptOut(pos.company.role ?? "", false, held)) {
    return (
      <View className="flex-1 items-center justify-center gap-group bg-background" style={{ padding: space.margin, paddingTop: insets.top + space.margin, paddingBottom: insets.bottom + space.margin }}>
        <Stack.Screen options={{ headerShown: false }} />
        <SymbolView {...symbolProps("clock")} size={44} tintColor={c.primary} />
        <Text accessibilityRole="header" className="text-center text-[22px] font-bold leading-[28px]">
          {deviceShiftLine(held.cashierName)}
        </Text>
        <Text className="text-center text-[16px] leading-[22px] text-muted-foreground">
          They must close it before anyone else uses this device. If they have left, a manager can sign in and force close it.
        </Text>
        <Button onPress={() => leave()} className="min-h-[52px] self-stretch">
          Sign out
        </Button>
      </View>
    );
  }
  const companyLogo = shownPicture(saved, logoUri);
  const companyName = pos.company.name;
  const branchName = pos.branch.name;
  const userLogin = pos.user.username;
  const userName = pos.user.displayName || userLogin;

  const groupsFirst = pos.settings.menuView === "groups";
  const showGroupCards = !pharmacy && groupsFirst && group === null && !words;
  // Enter, or the end of a scan: one item found by its code goes straight onto the order with the pack's batch
  // and expiry; several stay listed to choose from.
  const enterCode = () => {
    if (!found || !search.trim()) return;
    const one = oneFound(found);
    if (one) {
      addItem(one, packDetails(search));
      setSearch("");
    } else if (found.items.length === 0) toast.show({ message: "No item has that code." });
  };
  const hasOrder = pos.order.lines.length > 0;
  const canSwitch = pos.companies.length > 1 || pos.branches.length > 1;
  const showBar = hasOrder && orderWidth === 0;
  // The bottom bar below this screen owns the bottom safe area.
  const bottom = space.inset + (showBar ? BAR_HEIGHT + space.inset : 0);


  const waiting = pos.waitingSales;
  const header = (
    <View className="gap-item pt-stack">
      {pos.device.status !== "approved" && pos.device.status !== "unknown" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Verify this device"
          onPress={() => router.push("/device")}
          className="mx-inset min-h-[44px] flex-row items-center gap-item rounded-xl bg-muted p-inset active:opacity-70"
        >
          <SymbolView {...symbolProps("lock")} size={22} tintColor={c.primary} />
          <Text className="flex-1 text-[15px] leading-[20px]">
            {pos.device.status === "pending"
              ? "This device is waiting for the admin's approval before it can sell."
              : "This device can't sell yet. Verify it with the branch's licence key."}
          </Text>
          <SymbolView {...symbolProps("chevron.right")} size={16} tintColor={c.mutedForeground} />
        </Pressable>
      ) : null}
      {held?.refused ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Force close shift"
          onPress={() => router.push({ pathname: "/shift", params: { force: held.id } })}
          className="mx-inset min-h-[44px] flex-row items-center gap-item rounded-xl bg-muted p-inset active:opacity-70"
        >
          <SymbolView {...symbolProps("clock")} size={22} tintColor={c.primary} />
          <View className="flex-1">
            <Text className="text-[15px] leading-[20px]">{deviceShiftLine(held.cashierName)}</Text>
            <Text className="text-[15px] font-semibold leading-[20px] text-primary">Force close shift</Text>
          </View>
          <SymbolView {...symbolProps("chevron.right")} size={16} tintColor={c.primary} />
        </Pressable>
      ) : pos.device.status === "approved" && !pos.shift && pos.shiftLoaded === "ready" && !maySell(pos.company?.role ?? "") ? (
        <View className="mx-inset min-h-[44px] flex-row items-center gap-item rounded-xl bg-muted p-inset">
          <SymbolView {...symbolProps("clock")} size={22} tintColor={c.primary} />
          <Text className="flex-1 text-[15px] leading-[20px]">{MANAGER_NO_SHIFT}</Text>
        </View>
      ) : pos.device.status === "approved" && !pos.shift && pos.shiftLoaded !== "loading" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={pos.outgoing ? "Continue your shift" : "Open shift"}
          onPress={() => router.push("/shift")}
          className="mx-inset min-h-[44px] flex-row items-center gap-item rounded-xl bg-muted p-inset active:opacity-70"
        >
          <SymbolView {...symbolProps("clock")} size={22} tintColor={c.primary} />
          <Text className="flex-1 text-[15px] leading-[20px]">
            {pos.shiftLoaded === "failed"
              ? "Your shift could not be checked."
              : pos.outgoing
                ? `The cash you handed to ${pos.outgoing.toName || "the next cashier"} is not confirmed yet. Take it back to continue your shift.`
                : "Your shift is not open. Open it to take orders."}
          </Text>
          <SymbolView {...symbolProps("chevron.right")} size={16} tintColor={c.mutedForeground} />
        </Pressable>
      ) : null}
      {pos.offline || waiting > 0 ? (
        <View accessibilityRole="alert" className="mx-inset flex-row items-center gap-item rounded-xl bg-muted p-inset">
          <SymbolView {...symbolProps(pos.offline ? "wifi" : "arrow.clockwise")} size={22} tintColor={c.primary} />
          <Text className="flex-1 text-[15px] leading-[20px]">
            {pos.offline
              ? "No internet. You can keep selling."
              : pos.sendingSales
                ? "Sending sales made without internet."
                : pos.refusedSales > 0
                  ? "Some sales made without internet could not be saved yet."
                  : "Sales made without internet are waiting to be sent."}
            {waiting > 0 ? ` ${waiting} ${waiting === 1 ? "sale is" : "sales are"} kept on this phone.` : ""}
          </Text>
          {waiting > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send now"
              disabled={pos.sendingSales}
              onPress={pos.sendWaitingSales}
              className="min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3 active:opacity-60"
            >
              <Text className="text-[15px] font-semibold text-primary">Send now</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <View className="justify-center px-inset">
        <Input
          accessibilityLabel={pharmacy ? "Code, barcode or QR code" : "Search items"}
          placeholder={pharmacy ? "Code, barcode or QR code" : "Search items"}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          autoCapitalize="none"
          autoFocus={pharmacy}
          // The box stays ready for the next scan.
          submitBehavior={pharmacy ? "submit" : "blurAndSubmit"}
          onSubmitEditing={pharmacy ? enterCode : undefined}
          returnKeyType="search"
          className="text-[17px]"
          style={{ paddingRight: 48 }}
        />
        {search ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => {
              tick();
              setSearch("");
            }}
            className="absolute min-h-[44px] min-w-[44px] items-center justify-center active:opacity-50"
            style={{ right: space.inset }}
          >
            <SymbolView {...symbolProps("xmark.circle.fill")} size={22} tintColor={c.mutedForeground} />
          </Pressable>
        ) : null}
      </View>
      {showGroupCards || pharmacy ? null : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.stack, paddingHorizontal: space.inset }}>
          <Chip label={groupsFirst ? "Groups" : "All"} selected={group === null} onPress={() => setGroup(null)} />
          {groups.map((item) => (
            <Chip
              key={item.name}
              label={item.name}
              selected={item.name === group}
              onPress={() => {
                tick();
                setGroup(item.name);
              }}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );

  // Who is signed in, on the right of the top bar; a tap opens their account.
  const whoIsSignedIn = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`My account, ${userName}, ID ${userLogin}`}
      onPress={() => router.push("/account")}
      className="min-h-[44px] min-w-[44px] items-end justify-center px-1 active:opacity-60"
      style={{ maxWidth: 132 }}
    >
      <Text numberOfLines={1} className="text-[14px] font-semibold leading-[18px]" style={{ color: c.onBrand }}>
        {userName}
      </Text>
      <Text numberOfLines={1} className="text-[12px] font-medium leading-[16px]" style={{ color: c.onBrand }}>
        {`ID: ${userLogin}`}
      </Text>
    </Pressable>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <Stack.Screen
        options={{
          title: companyName,
          // The signed-in company's own logo sits beside its name; a company without one shows the name alone.
          headerTitle: () => (
            <View className="flex-1 flex-row items-center gap-stack">
              {companyLogo ? (
                <Image
                  source={{ uri: companyLogo }}
                  accessibilityLabel={`${companyName} logo`}
                  contentFit="contain"
                  transition={200}
                  style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: c.onBrand }}
                />
              ) : null}
              <View className="flex-1">
                <Text
                  accessibilityRole="header"
                  numberOfLines={1}
                  className="text-[18px] font-semibold leading-[22px]"
                  style={{ color: c.onBrand }}
                >
                  {companyName}
                </Text>
                <Text numberOfLines={1} className="text-[13px] font-medium leading-[17px]" style={{ color: c.onBrand }}>
                  {branchName}
                </Text>
              </View>
              {Platform.OS === "ios" ? whoIsSignedIn : null}
            </View>
          ),
        }}
      />
      <HeaderActions
        leading={Platform.OS === "ios" ? undefined : whoIsSignedIn}
        actions={[
          {
            icon: "arrow.triangle.2.circlepath",
            label: running ? "Syncing pictures" : "Sync pictures",
            onPress: () => {
              if (running) return;
              tick();
              toast.show({ message: "Syncing pictures…" });
              void sync(true);
            },
          },
          {
            icon: "ellipsis.circle",
            label: "More",
            menu: [
              ...(pos.isAdmin
                ? [
                    { label: "Settings", icon: "gearshape" as const, onPress: () => router.push("/settings") },
                  ]
                : []),
              // The look of every till belongs to the system admin alone.
              ...(pos.user?.systemAdmin
                ? [
                    { label: "Theme", icon: "paintpalette" as const, onPress: () => router.push("/theme") },
                    { label: "Sign-in screen", icon: "photo" as const, onPress: () => router.push("/login-template") },
                  ]
                : []),
              ...(canSwitch
                ? [{ label: pos.companies.length > 1 ? "Change company" : "Change branch", icon: "storefront" as const, onPress: () => leave("leaveBranch") }]
                : []),
              // A manager never opens a shift, so the menu offers it only to someone who sells or has one to close.
              ...(pos.shift || maySell(pos.company?.role ?? "")
                ? [{ label: pos.shift ? "Close shift" : pos.outgoing ? "Continue your shift" : "Open shift", icon: "clock" as const, onPress: () => router.push("/shift") }]
                : []),
              // The cashier's cash box and payment totals so far, and their earlier shifts.
              ...(pos.shift || maySell(pos.company?.role ?? "")
                ? [{ label: "My shift", icon: "clock" as const, onPress: () => router.push("/my-shift") }]
                : []),
              // A return gives money back from the cashier's own shift, so only someone who sells gets it.
              ...(maySell(pos.company?.role ?? "")
                ? [{ label: "Sales Return", icon: "arrow.uturn.backward" as const, onPress: () => router.push("/return") }]
                : []),
              // What the branch bought from suppliers; the server checks the permission again.
              ...(pos.isAdmin ? [{ label: "Purchase", icon: "shippingbox" as const, onPress: () => router.push("/purchases") }] : []),
              // A manager or admin corrects handed-over cash when the cash box holds a different amount.
              // Every shift open now in the admin's or manager's branches, with force close.
              ...(mayCollect(pos.company?.role ?? "")
                ? [{ label: "Open shifts", icon: "clock" as const, onPress: () => router.push("/open-shifts") }]
                : []),
              ...(mayCollect(pos.company?.role ?? "")
                ? [{ label: "Cash handovers", icon: "clock" as const, onPress: () => router.push("/handovers") }]
                : []),
              { label: "My account", icon: "person.circle" as const, onPress: () => router.push("/account") },
              { label: "This device", icon: "lock" as const, onPress: () => router.push("/device") },
              { label: "Sign out", icon: "rectangle.portrait.and.arrow.right", onPress: () => leave() },
            ],
          },
        ]}
      />
      <View className="flex-1 flex-row">
      <View className="flex-1">
      {pos.tillLoaded !== "ready" ? (
        <ScrollView className="bg-background" contentInsetAdjustmentBehavior="automatic">
          {pos.tillLoaded === "loading" ? <SkeletonTiles width={width} columns={columns} /> : <LoadProblem message="The menu could not be loaded." onRetry={pos.reload} />}
        </ScrollView>
      ) : showGroupCards ? (
        <FlatList
          className="bg-background"
          key={`groups-${columns}`}
          numColumns={columns}
          data={groups}
          keyExtractor={(item) => item.name}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          columnWrapperStyle={columns > 1 ? { gap: space.item, paddingHorizontal: space.inset } : undefined}
          contentContainerStyle={{ gap: space.item, paddingBottom: bottom }}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <Text className="px-inset pt-group text-center text-[17px] leading-[22px] text-muted-foreground">
              This company's menu is empty. Its admin adds items in Menu on the BeanzPOS website.
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.name}, ${item.count} items`}
              onPress={() => {
                tick();
                setGroup(item.name);
              }}
              className="active:opacity-80"
              style={{ width }}
            >
              <View className="flex-row flex-wrap" style={{ width, height: width * 0.78, borderRadius: radius.control, borderWidth: hairline, borderColor: c.border, backgroundColor: c.card, overflow: "hidden" }}>
                {item.photos.map((uri) => (
                  <Image key={uri} source={{ uri }} contentFit="cover" transition={200} style={{ width: Math.floor((width - 2) / 2), height: Math.floor((width * 0.78 - 2) / 2) }} />
                ))}
              </View>
              <Text className="mt-stack text-[17px] font-semibold leading-[22px]">{item.name}</Text>
              <Text className="text-[13px] leading-[18px] text-muted-foreground">{item.count} items</Text>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          className="bg-background"
          key={`items-${columns}`}
          numColumns={columns}
          data={shown}
          keyExtractor={(item) => item.key}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          columnWrapperStyle={columns > 1 ? { gap: space.item, paddingHorizontal: space.inset } : undefined}
          contentContainerStyle={{ gap: space.item, paddingBottom: bottom }}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <Text className="px-inset pt-group text-center text-[17px] leading-[22px] text-muted-foreground">
              {words ? `No items match “${search.trim()}”.` : pharmacy ? "Scan a pack or type its code, barcode or QR code. One match goes onto the order; several are listed to choose from." : "There are no items here yet."}
            </Text>
          }
          extraData={lines}
          renderItem={renderTile}
          initialNumToRender={columns * 4}
          maxToRenderPerBatch={columns * 3}
          windowSize={7}
        />
      )}
      {/* Beside the order, the bottom buttons stop where the order begins. */}
      <BottomBar inMenu />
      </View>
      {orderWidth > 0 ? (
        <View style={{ width: orderWidth, borderLeftWidth: hairline, borderLeftColor: c.border }}>
          <OrderPanel beside />
        </View>
      ) : null}
      </View>
      {showBar ? (
        <View pointerEvents="box-none" style={{ position: "absolute", left: space.inset, right: space.inset, bottom: space.inset }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View order, ${pos.totals.itemCount} items, ${formatMoney(pos.totals.total, pos.settings.currency)}`}
            onPress={() => router.push("/order")}
            className="flex-row items-center gap-item bg-primary px-inset active:opacity-90"
            style={{ height: BAR_HEIGHT, borderRadius: radius.card, shadowColor: c.foreground, shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 }}
          >
            <View className="min-w-[32px] items-center justify-center rounded-full bg-primary-foreground px-2" style={{ height: 32 }}>
              <Text className="text-[15px] font-bold text-primary" style={{ fontVariant: ["tabular-nums"] }}>
                {pos.totals.itemCount}
              </Text>
            </View>
            <Text className="flex-1 text-[17px] font-semibold text-primary-foreground">View order</Text>
            <Text className="text-[17px] font-bold text-primary-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {formatMoney(pos.totals.total, pos.settings.currency)}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <VariantPicker
        tile={choosing}
        currency={currency}
        sellNegativeStock={sellNegativeStock}
        stockLeft={stockLeft}
        canAdd={canAdd}
        inOrder={(product) => lines.find((line) => line.id === product.id)?.quantity ?? 0}
        picture={(product) => shownPicture(saved, pictureUri(product.photo))}
        onPick={(product) => {
          setChoosing(null);
          pickItem(product);
        }}
        onClose={() => setChoosing(null)}
      />
    </KeyboardAvoidingView>
  );
}

type ItemTileProps = {
  /** One item, or one item with its choices behind a single button. */
  tile: MenuTile<Product>;
  width: number;
  onAdd: (tile: MenuTile<Product>) => void;
  onAbout: (product: Product) => void;
  left: number | null;
  inOrder: number;
  blocked: boolean;
  badge: string | null;
  /** The item's photo, from the device when it is saved there. */
  picture: string | undefined;
  currency: string;
  sellNegativeStock: boolean;
};

const ItemTile = memo(function ItemTile({ tile, width, onAdd, onAbout, left, inOrder, blocked, badge, picture: uri, currency, sellNegativeStock }: ItemTileProps) {
  const c = useThemeColors();
  const choices = hasChoices(tile);
  const product = tile.choices[0];
  if (!product) return null;
  const price = choices ? `From ${formatMoney(fromPrice(tile), currency)}` : formatMoney(product.price, currency);
  return (
    <View style={{ width }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${tile.name}, ${price}${choices ? `, ${tile.choices.length} choices` : left === null ? "" : blocked ? ", no stock left" : `, ${left} in stock`}`}
        accessibilityState={{ disabled: blocked }}
        disabled={blocked}
        onPress={() => onAdd(tile)}
        className="active:opacity-80"
        style={{ opacity: blocked ? 0.45 : 1 }}
      >
        <View style={{ width, height: width * 0.78, borderRadius: radius.control, borderWidth: hairline, borderColor: c.border, backgroundColor: c.card, overflow: "hidden" }}>
          {uri ? (
            <Image source={{ uri }} contentFit="cover" transition={200} style={{ flex: 1 }} />
          ) : (
            <View className="flex-1 items-center justify-center">
              <Text className="text-[34px] font-bold leading-[40px] text-muted-foreground">{tile.name.charAt(0)}</Text>
            </View>
          )}
          {badge ? (
            <View className="absolute bottom-2 left-2 rounded-full bg-foreground px-2 py-1">
              <Text className="text-[13px] font-semibold leading-[18px] text-background">{badge}</Text>
            </View>
          ) : null}
          {inOrder > 0 ? (
            <View className="absolute right-2 top-2 min-w-[28px] items-center justify-center rounded-full bg-primary px-2" style={{ height: 28 }}>
              <Text className="text-[15px] font-bold text-primary-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                {inOrder}
              </Text>
            </View>
          ) : null}
        </View>
        <Text className="mt-stack text-[15px] font-semibold leading-[20px]">{tile.name}</Text>
      </Pressable>
      <View className="flex-row items-center justify-between">
        <View className="flex-1">
          <Text className="text-[15px] font-bold leading-[20px]" style={{ fontVariant: ["tabular-nums"] }}>
            {price}
          </Text>
          {choices ? (
            <Text className="text-[13px] leading-[18px] text-muted-foreground">{`${tile.choices.length} choices`}</Text>
          ) : left === null ? null : (
            <Text className="text-[13px] leading-[18px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {left <= 0 && !sellNegativeStock ? "No stock" : `${left} left`}
            </Text>
          )}
        </View>
        {/* Each choice has its own details, so a button with choices keeps the row's height without the info button. */}
        {choices ? (
          <View style={{ minHeight: 44 }} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`About ${product.name}`}
            onPress={() => onAbout(product)}
            className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-50"
          >
            <SymbolView {...symbolProps("info.circle")} size={22} tintColor={c.mutedForeground} />
          </Pressable>
        )}
      </View>
    </View>
  );
});
